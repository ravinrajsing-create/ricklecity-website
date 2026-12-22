//! /api/panel: pintu masuk dashboard staf, tiket chat, dan isi web. Logikanya ada di src/lib.rs.
//!
//!   GET   isi web hasil edit dashboard (publik, di-cache CDN)
//!   POST  {"op": "...", ...}  semua aksi lain
//!
//! Environment Variables di Vercel:
//!   REDIS_URL               database (otomatis dari Storage)
//!   DISCORD_TICKET_WEBHOOK  notifikasi tiket ke Discord
//!   PANEL_SETUP_HASH        sha256 token pembuatan akun dev pertama

use http_body_util::{BodyExt, Limited};
use redis::aio::ConnectionManager;
use ricklecity::{connect, content, handle, Ctx, Error, Out};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::sync::OnceCell;
use tokio::time::timeout;
use vercel_runtime::{service_fn, AppState, Request, Response, ResponseBody};

static DB: OnceCell<ConnectionManager> = OnceCell::const_new();

async fn db() -> Result<ConnectionManager, Error> {
    let con = DB
        .get_or_try_init(|| async {
            let url = std::env::var("REDIS_URL")?;
            Ok::<_, Error>(timeout(Duration::from_secs(6), connect(&url)).await??)
        })
        .await?
        .clone();
    // koneksi lama bisa putus saat fungsi tidur; PING pertama memicu sambung ulang
    for _ in 0..3 {
        let mut c = con.clone();
        if let Ok(Ok(_)) = timeout(Duration::from_secs(2), redis::cmd("PING").query_async::<String>(&mut c)).await {
            return Ok(con);
        }
    }
    Err("database tidak bisa dihubungi".into())
}

fn header<'a>(req: &'a Request, name: &str) -> &'a str {
    req.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("")
}

fn send(status: u16, body: &Value, cache: &str, cookie: Option<String>) -> Result<Response<ResponseBody>, Error> {
    let mut r = Response::builder()
        .status(status)
        .header("Content-Type", "application/json; charset=utf-8")
        .header("Cache-Control", cache);
    if let Some(c) = cookie {
        r = r.header("Set-Cookie", c);
    }
    Ok(r.body(body.to_string().into())?)
}

async fn route(req: Request) -> Result<Response<ResponseBody>, Error> {
    let get = req.method().as_str() == "GET";
    if !get {
        if req.method().as_str() != "POST" {
            return send(405, &json!({ "error": "Gunakan POST." }), "no-store", None);
        }
        // tolak permintaan dari situs lain (CSRF)
        let host = header(&req, "host").to_string();
        if !header(&req, "content-type").starts_with("application/json") || header(&req, "origin") != format!("https://{}", host) {
            return send(403, &json!({ "error": "Permintaan ditolak." }), "no-store", None);
        }
    }
    let ip = header(&req, "x-real-ip").to_string();
    let sid: Option<String> =
        header(&req, "cookie").split(';').find_map(|c| c.trim().strip_prefix("__Host-rk=")).map(String::from);

    let ctx = Ctx {
        db: db().await?,
        prefix: "rk:".into(),
        ip,
        setup_hash: std::env::var("PANEL_SETUP_HASH").unwrap_or_default(),
        webhook: std::env::var("DISCORD_TICKET_WEBHOOK").ok(),
        site: "https://ricklecity.my.id".into(),
    };
    if get {
        return send(200, &content(&ctx).await?, "public, max-age=0, s-maxage=10, stale-while-revalidate=30", None);
    }

    let Ok(raw) = Limited::new(req.into_body(), 80 * 1024).collect().await else {
        return send(413, &json!({ "error": "Isinya terlalu besar." }), "no-store", None);
    };
    let Ok(body) = serde_json::from_slice::<Value>(&raw.to_bytes()) else {
        return send(400, &json!({ "error": "Format data tidak valid." }), "no-store", None);
    };
    let Out { status, body, session } = handle(&ctx, sid.as_deref(), &body).await?;
    let cookie = session.map(|s| {
        let age = if s.is_empty() { 0 } else { 7 * 86_400 };
        format!("__Host-rk={}; Path=/; Max-Age={}; HttpOnly; Secure; SameSite=Strict", s, age)
    });
    send(status, &body, "no-store", cookie)
}

async fn handler(req: Request, _state: AppState) -> Result<Response<ResponseBody>, Error> {
    match route(req).await {
        Ok(r) => Ok(r),
        Err(e) => {
            eprintln!("panel: {}", e); // detail hanya di log Vercel
            send(500, &json!({ "error": "Server sedang bermasalah. Coba lagi sebentar." }), "no-store", None)
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    vercel_runtime::run(service_fn(handler)).await
}

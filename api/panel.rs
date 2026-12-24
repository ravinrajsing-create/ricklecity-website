//! /api/panel: pintu masuk dashboard staf, tiket chat, dan isi web. Logikanya ada di src/lib.rs.
//!
//!   GET   isi web hasil edit dashboard (publik, di-cache CDN)
//!   POST  {"op": "...", ...}  semua aksi lain
//!
//! Environment Variables di Vercel:
//!   REDIS_URL               database (otomatis dari Storage)
//!   DISCORD_TICKET_WEBHOOK  notifikasi tiket ke Discord
//!   SERVER_KEY_HASH         sha256 kunci server Minecraft untuk aksi server.* (/linkweb)
//!   PANEL_SETUP_HASH        sha256 token pembuatan akun dev pertama

use http_body_util::{BodyExt, Limited};
use redis::aio::ConnectionManager;
use ricklecity::{connect, content, handle, server, sha, Ctx, Error, Out};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::sync::Mutex;
use tokio::time::timeout;
use vercel_runtime::{service_fn, AppState, Request, Response, ResponseBody};

static DB: Mutex<Option<ConnectionManager>> = Mutex::const_new(None);

/// Koneksi dipakai ulang antar permintaan. Kalau putus diam-diam saat fungsi tidur, buat yang baru.
async fn db() -> Result<ConnectionManager, Error> {
    let mut slot = DB.lock().await;
    if let Some(con) = slot.as_ref() {
        let mut c = con.clone();
        if let Ok(Ok(_)) = timeout(Duration::from_millis(1200), redis::cmd("PING").query_async::<String>(&mut c)).await {
            return Ok(c);
        }
        *slot = None;
    }
    let url = std::env::var("REDIS_URL")?;
    let con = timeout(Duration::from_secs(5), connect(&url)).await??;
    *slot = Some(con.clone());
    Ok(con)
}

fn header<'a>(req: &'a Request, name: &str) -> &'a str {
    req.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("")
}

fn send(status: u16, body: &Value, cache: &str, cookies: Vec<String>) -> Result<Response<ResponseBody>, Error> {
    let mut r = Response::builder()
        .status(status)
        .header("Content-Type", "application/json; charset=utf-8")
        .header("Cache-Control", cache);
    for c in cookies {
        r = r.header("Set-Cookie", c);
    }
    Ok(r.body(body.to_string().into())?)
}

async fn route(req: Request) -> Result<Response<ResponseBody>, Error> {
    let get = req.method().as_str() == "GET";
    let mc = match header(&req, "authorization").strip_prefix("Bearer ") {
        Some(key) => std::env::var("SERVER_KEY_HASH").is_ok_and(|h| h.len() == 64 && sha(key.trim()) == h),
        None => false,
    };
    if !get {
        if req.method().as_str() != "POST" {
            return send(405, &json!({ "error": "Gunakan POST." }), "no-store", vec![]);
        }
        // tolak permintaan dari situs lain (CSRF)
        let host = header(&req, "host").to_string();
        if !mc && (!header(&req, "content-type").starts_with("application/json") || header(&req, "origin") != format!("https://{}", host)) {
            return send(403, &json!({ "error": "Permintaan ditolak." }), "no-store", vec![]);
        }
    }
    let ip = header(&req, "x-real-ip").to_string();
    let cookie = |name: &str| -> Option<String> {
        header(&req, "cookie").split(';').find_map(|c| c.trim().strip_prefix(name)).map(String::from)
    };
    let (sid, player) = (cookie("__Host-rk="), cookie("__Host-rkp="));

    let ctx = Ctx {
        db: db().await?,
        prefix: "rk:".into(),
        ip,
        player,
        setup_hash: std::env::var("PANEL_SETUP_HASH").unwrap_or_default(),
        webhook: std::env::var("DISCORD_TICKET_WEBHOOK").ok(),
        site: "https://ricklecity.my.id".into(),
    };
    if get {
        return send(200, &content(&ctx).await?, "public, max-age=0, s-maxage=10, stale-while-revalidate=30", vec![]);
    }

    let Ok(raw) = Limited::new(req.into_body(), 80 * 1024).collect().await else {
        return send(413, &json!({ "error": "Isinya terlalu besar." }), "no-store", vec![]);
    };
    let Ok(body) = serde_json::from_slice::<Value>(&raw.to_bytes()) else {
        return send(400, &json!({ "error": "Format data tidak valid." }), "no-store", vec![]);
    };
    let Out { status, body, session, player } =
        if mc { server(&ctx, &body).await? } else { handle(&ctx, sid.as_deref(), &body).await? };
    let set = |name: &str, value: Option<String>, days: u32| {
        value.map(|v| {
            let age = if v.is_empty() { 0 } else { days * 86_400 };
            format!("{}={}; Path=/; Max-Age={}; HttpOnly; Secure; SameSite=Strict", name, v, age)
        })
    };
    let cookies = [set("__Host-rk", session, 7), set("__Host-rkp", player, 30)].into_iter().flatten().collect();
    send(status, &body, "no-store", cookies)
}

async fn handler(req: Request, _state: AppState) -> Result<Response<ResponseBody>, Error> {
    match route(req).await {
        Ok(r) => Ok(r),
        Err(e) => {
            eprintln!("panel: {}", e); // detail hanya di log Vercel
            send(500, &json!({ "error": "Server sedang bermasalah. Coba lagi sebentar." }), "no-store", vec![])
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    vercel_runtime::run(service_fn(handler)).await
}

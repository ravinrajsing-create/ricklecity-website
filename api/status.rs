//! /api/status: fungsi Vercel yang ditulis dengan Rust.
//!
//! Mengambil langsung:
//!   1. Status server Minecraft (Server List Ping ke server utama lewat record SRV)
//!   2. Jumlah member & online Discord (dari kode undangan)
//!
//! Hasil di-cache 30 detik di CDN Vercel supaya server tidak dibanjiri ping.
//! Bisa diatur lewat Environment Variables di Vercel:
//!   MC_HOST         (default: ricklecity.my.id)
//!   DISCORD_INVITE  (default: mXku54HCy)

use serde_json::{json, Value};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;
use vercel_runtime::{service_fn, AppState, Error, Request, Response, ResponseBody};

const MC_HOST_DEFAULT: &str = "ricklecity.my.id";
const DISCORD_INVITE_DEFAULT: &str = "mXku54HCy";

type AnyErr = Box<dyn std::error::Error + Send + Sync>;

/* ---------- Protokol Minecraft: VarInt ---------- */

fn write_varint(mut n: u32, out: &mut Vec<u8>) {
    loop {
        let mut b = (n & 0x7f) as u8;
        n >>= 7;
        if n != 0 {
            b |= 0x80;
        }
        out.push(b);
        if n == 0 {
            break;
        }
    }
}

async fn read_varint(s: &mut TcpStream) -> std::io::Result<u32> {
    let mut n: u32 = 0;
    for i in 0..5 {
        let b = s.read_u8().await?;
        n |= ((b & 0x7f) as u32) << (7 * i);
        if b & 0x80 == 0 {
            return Ok(n);
        }
    }
    Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "varint terlalu panjang"))
}

/* ---------- Cari alamat server lewat record SRV (DNS-over-HTTPS) ---------- */

async fn resolve_srv(client: &reqwest::Client, host: &str) -> (String, u16) {
    let url = format!(
        "https://cloudflare-dns.com/dns-query?name=_minecraft._tcp.{}&type=SRV",
        host
    );
    if let Ok(v) = fetch_json(client, &url, Some("application/dns-json")).await {
        if let Some(answers) = v["Answer"].as_array() {
            for a in answers {
                if a["type"].as_u64() != Some(33) {
                    continue;
                }
                // format data: "priority weight port target"
                let parts: Vec<&str> = a["data"].as_str().unwrap_or("").split_whitespace().collect();
                if parts.len() == 4 {
                    if let Ok(port) = parts[2].parse::<u16>() {
                        return (parts[3].trim_end_matches('.').to_string(), port);
                    }
                }
            }
        }
    }
    (host.to_string(), 25565)
}

/* ---------- Server List Ping ---------- */

async fn ping(host: &str, port: u16) -> Result<Value, AnyErr> {
    let mut s = TcpStream::connect((host, port)).await?;

    let mut hs = Vec::new();
    write_varint(0x00, &mut hs); // id paket handshake
    write_varint(772, &mut hs); // versi protokol (1.21.x)
    write_varint(host.len() as u32, &mut hs);
    hs.extend_from_slice(host.as_bytes());
    hs.extend_from_slice(&port.to_be_bytes());
    write_varint(1, &mut hs); // state berikutnya: status

    let mut pkt = Vec::new();
    write_varint(hs.len() as u32, &mut pkt);
    pkt.extend_from_slice(&hs);
    pkt.extend_from_slice(&[0x01, 0x00]); // status request
    s.write_all(&pkt).await?;

    let _len = read_varint(&mut s).await?;
    let _id = read_varint(&mut s).await?;
    let str_len = read_varint(&mut s).await? as usize;
    if str_len > 1_000_000 {
        return Err("respon terlalu besar".into());
    }
    let mut buf = vec![0u8; str_len];
    s.read_exact(&mut buf).await?;
    Ok(serde_json::from_slice(&buf)?)
}

async fn get_server(client: &reqwest::Client, host: &str) -> Value {
    let (target, port) = resolve_srv(client, host).await;
    match timeout(Duration::from_secs(5), ping(&target, port)).await {
        Ok(Ok(s)) => {
            let players = &s["players"];
            let names: Vec<String> = players["sample"]
                .as_array()
                .map(|list| {
                    list.iter()
                        .filter_map(|p| p["name"].as_str())
                        .filter(|n| !n.is_empty() && !n.contains('§'))
                        .take(20)
                        .map(String::from)
                        .collect()
                })
                .unwrap_or_default();
            json!({
                "online": true,
                "players": players["online"].as_u64().unwrap_or(0),
                "max": players["max"].as_u64().unwrap_or(0),
                "names": names,
                "version": s["version"]["name"].as_str(),
            })
        }
        _ => json!({ "online": false, "players": 0, "max": 0, "names": [], "version": null }),
    }
}

/* ---------- Discord ---------- */

async fn fetch_json(
    client: &reqwest::Client,
    url: &str,
    accept: Option<&str>,
) -> Result<Value, reqwest::Error> {
    let mut req = client.get(url);
    if let Some(a) = accept {
        req = req.header("accept", a);
    }
    req.send().await?.error_for_status()?.json::<Value>().await
}

async fn get_discord(client: &reqwest::Client, code: &str) -> Value {
    let url = format!("https://discord.com/api/v10/invites/{}?with_counts=true", code);
    match fetch_json(client, &url, None).await {
        Ok(d) => {
            let g = &d["guild"];
            let icon = match (g["id"].as_str(), g["icon"].as_str()) {
                (Some(id), Some(ic)) => Value::String(format!(
                    "https://cdn.discordapp.com/icons/{}/{}.png?size=128",
                    id, ic
                )),
                _ => Value::Null,
            };
            json!({
                "ok": true,
                "name": g["name"].as_str(),
                "members": d["approximate_member_count"].as_u64().unwrap_or(0),
                "online": d["approximate_presence_count"].as_u64().unwrap_or(0),
                "icon": icon,
            })
        }
        Err(e) => json!({
            "ok": false, "name": null, "members": 0, "online": 0, "icon": null,
            "error": format!("{:?}", e),
        }),
    }
}

/* ---------- Handler ---------- */

async fn handler(req: Request, _state: AppState) -> Result<Response<ResponseBody>, Error> {
    let host = std::env::var("MC_HOST").unwrap_or_else(|_| MC_HOST_DEFAULT.to_string());
    // ?invite=KODE dikirim halaman web, supaya link Discord yang diganti di dashboard ikut terbaca
    let asked = req.uri().query().unwrap_or("").split('&').find_map(|p| p.strip_prefix("invite=")).map(String::from);
    let code = asked
        .filter(|c| (2..=32).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .or_else(|| std::env::var("DISCORD_INVITE").ok())
        .unwrap_or_else(|| DISCORD_INVITE_DEFAULT.to_string());

    let client = reqwest::Client::builder()
        .user_agent("RickleCityWebsite (status)")
        .timeout(Duration::from_secs(6))
        .build()?;

    let (server, discord) = tokio::join!(get_server(&client, &host), get_discord(&client, &code));

    let updated = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let body = json!({
        "server": server,
        "discord": discord,
        "updated": updated,
        "runtime": "rust",
    })
    .to_string();

    Ok(Response::builder()
        .status(200)
        .header("Content-Type", "application/json; charset=utf-8")
        .header("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60")
        .body(body.into())?)
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    let app = service_fn(handler);
    vercel_runtime::run(app).await
}

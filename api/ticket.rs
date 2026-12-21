//! /api/ticket: menerima tiket bantuan dari website lalu meneruskannya ke Discord (webhook).
//!
//! Environment Variables di Vercel (Project → Settings → Environment Variables):
//!   DISCORD_TICKET_WEBHOOK  (wajib)  URL webhook channel tiket di Discord
//!   DISCORD_TICKET_FORUM    (opsional) isi "1" kalau channel-nya Forum: tiap tiket jadi post sendiri
//!   DISCORD_TICKET_ROLE     (opsional) ID role staf yang di-ping saat ada tiket baru

use http_body_util::{BodyExt, Limited};
use serde_json::{json, Value};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use vercel_runtime::{service_fn, AppState, Error, Request, Response, ResponseBody};

const CATEGORIES: [(&str, &str, u32); 4] = [
    ("lapor", "Lapor Pemain", 0xef4444),
    ("banding", "Banding Hukuman", 0xeab308),
    ("bug", "Lapor Bug", 0x3b82f6),
    ("lainnya", "Bantuan / Lainnya", 0x22c55e),
];

fn reply(status: u16, v: Value) -> Result<Response<ResponseBody>, Error> {
    Ok(Response::builder()
        .status(status)
        .header("Content-Type", "application/json; charset=utf-8")
        .header("Cache-Control", "no-store")
        .body(v.to_string().into())?)
}

fn fail(status: u16, msg: &str) -> Result<Response<ResponseBody>, Error> {
    reply(status, json!({ "ok": false, "error": msg }))
}

/// Ambil teks, rapikan spasi, batasi panjang (dalam karakter).
fn text(v: &Value, key: &str, max: usize) -> String {
    let s = v[key].as_str().unwrap_or("").trim();
    s.chars().take(max).collect()
}

/// Cegah format/mention berlebihan di Discord.
fn clean(s: &str) -> String {
    s.replace('@', "@\u{200b}").replace("```", "'''")
}

fn ticket_id() -> String {
    let n = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let mixed = (n ^ (n >> 23) ^ (n >> 41)) as u64;
    format!("RC-{:06X}", mixed & 0xFF_FFFF)
}

async fn handler(req: Request, _state: AppState) -> Result<Response<ResponseBody>, Error> {
    if req.method().as_str() != "POST" {
        return fail(405, "Gunakan POST.");
    }

    let bytes = match Limited::new(req.into_body(), 16 * 1024).collect().await {
        Ok(b) => b.to_bytes(),
        Err(_) => return fail(413, "Isi tiket terlalu besar."),
    };
    let data: Value = match serde_json::from_slice(&bytes) {
        Ok(v) => v,
        Err(_) => return fail(400, "Format data tidak valid."),
    };

    // Jebakan bot: kolom tersembunyi harus kosong, dan form tidak boleh dikirim terlalu cepat.
    let fake_ok = json!({ "ok": true, "id": ticket_id() });
    if !text(&data, "website", 200).is_empty() {
        return reply(200, fake_ok);
    }
    if data["elapsed"].as_u64().unwrap_or(0) < 4000 {
        return fail(400, "Terlalu cepat. Coba periksa lagi isian tiketmu, lalu kirim ulang.");
    }

    let cat_key = text(&data, "category", 20);
    let Some(&(_, cat_name, color)) = CATEGORIES.iter().find(|c| c.0 == cat_key) else {
        return fail(400, "Pilih kategori tiket.");
    };
    let mc = text(&data, "minecraft", 16);
    let discord = text(&data, "discord", 40);
    let title = text(&data, "title", 80);
    let detail = text(&data, "detail", 1500);
    let proof = text(&data, "proof", 300);

    let mc_ok = mc.len() >= 3 && mc.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    if !mc_ok {
        return fail(400, "Nama Minecraft 3–16 karakter (huruf, angka, _).");
    }
    if discord.chars().count() < 2 {
        return fail(400, "Isi username Discord kamu.");
    }
    if title.chars().count() < 5 {
        return fail(400, "Judul minimal 5 karakter.");
    }
    if detail.chars().count() < 20 {
        return fail(400, "Jelaskan masalahnya minimal 20 karakter.");
    }
    if !proof.is_empty() && !(proof.starts_with("https://") || proof.starts_with("http://")) {
        return fail(400, "Link bukti harus diawali http:// atau https://");
    }

    let Ok(webhook) = std::env::var("DISCORD_TICKET_WEBHOOK") else {
        return fail(503, "Tiket online belum diaktifkan. Silakan buat tiket lewat Discord.");
    };
    if !webhook.starts_with("https://discord.com/api/webhooks/")
        && !webhook.starts_with("https://discordapp.com/api/webhooks/")
    {
        return fail(503, "Tiket online belum diatur dengan benar. Silakan buat tiket lewat Discord.");
    }

    let id = ticket_id();
    let proof_field = if proof.is_empty() { "-".to_string() } else { proof.clone() };
    let mut payload = json!({
        "username": "Tiket Website",
        "allowed_mentions": { "parse": [] },
        "embeds": [{
            "title": format!("{} · {}", cat_name, clean(&title)),
            "description": clean(&detail),
            "color": color,
            "fields": [
                { "name": "ID Tiket", "value": id.clone(), "inline": true },
                { "name": "Nama Minecraft", "value": clean(&mc), "inline": true },
                { "name": "Discord", "value": clean(&discord), "inline": true },
                { "name": "Bukti", "value": clean(&proof_field), "inline": false },
            ],
            "footer": { "text": "Dikirim dari ricklecity.my.id" },
            "timestamp": chrono_like_now(),
        }]
    });
    if let Ok(role) = std::env::var("DISCORD_TICKET_ROLE") {
        if !role.is_empty() && role.chars().all(|c| c.is_ascii_digit()) {
            payload["content"] = json!(format!("<@&{}> tiket baru: **{}**", role, id));
            payload["allowed_mentions"] = json!({ "roles": [role] });
        }
    }
    if std::env::var("DISCORD_TICKET_FORUM").map(|v| v == "1").unwrap_or(false) {
        let name: String = format!("{} · {} · {}", id, cat_name, title).chars().take(95).collect();
        payload["thread_name"] = json!(name);
    }

    let client = reqwest::Client::builder()
        .user_agent("RickleCityWebsite (ticket)")
        .timeout(Duration::from_secs(8))
        .build()?;
    match client.post(&webhook).json(&payload).send().await {
        Ok(r) if r.status().is_success() => reply(200, json!({ "ok": true, "id": id })),
        Ok(r) if r.status().as_u16() == 429 => fail(429, "Sedang banyak tiket. Coba lagi sebentar."),
        _ => fail(502, "Tiket gagal terkirim ke Discord. Coba lagi atau buat tiket lewat Discord."),
    }
}

/// Waktu sekarang dalam format ISO-8601 (UTC) untuk embed Discord, tanpa crate tambahan.
fn chrono_like_now() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64;
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    let (h, m, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    // algoritma tanggal sipil (Howard Hinnant)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if mo <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z", y, mo, d, h, m, s)
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    let app = service_fn(handler);
    vercel_runtime::run(app).await
}

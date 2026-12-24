//! Inti dashboard Rickle City: akun staf, tiket chat, dan isi web. Data disimpan di Redis (REDIS_URL).
//! Dipakai oleh api/panel.rs. Semua aksi masuk lewat `handle` dengan body JSON {"op": "..."}.

use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use redis::{aio::ConnectionManager, FromRedisValue};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

mod link;
pub use link::server;

pub type Error = Box<dyn std::error::Error + Send + Sync>;
type Res = Result<Out, Error>;

const SESSION_SECS: u64 = 7 * 86_400;
const INVITE_SECS: u64 = 48 * 3_600;
const MAX_MESSAGES: i64 = 400;
const CATEGORIES: [(&str, &str, u32); 4] = [
    ("lapor", "Lapor Pemain", 0xef4444),
    ("banding", "Banding Hukuman", 0xeab308),
    ("bug", "Lapor Bug", 0x3b82f6),
    ("lainnya", "Bantuan / Lainnya", 0x22c55e),
];
const STATUSES: [(&str, &str); 4] =
    [("terbuka", "Terbuka"), ("diterima", "Diterima"), ("ditolak", "Ditolak"), ("selesai", "Selesai")];
const SECTIONS: [&str; 5] = ["situs", "jobs", "zones", "rules", "team"];

/// Sambungkan ke Redis (rediss:// = terenkripsi TLS).
pub async fn connect(url: &str) -> Result<ConnectionManager, Error> {
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    Ok(ConnectionManager::new(redis::Client::open(url)?).await?)
}

pub struct Ctx {
    pub db: ConnectionManager,
    pub prefix: String,
    pub ip: String,
    /// token sesi pemain dari cookie
    pub player: Option<String>,
    /// sha256 dari token akun dev pertama; hanya berlaku selama belum ada akun
    pub setup_hash: String,
    pub webhook: Option<String>,
    pub site: String,
}

pub struct Out {
    pub status: u16,
    pub body: Value,
    /// Some("") = hapus sesi, Some(token) = sesi baru
    pub session: Option<String>,
    /// sama seperti `session`, untuk pemain yang menghubungkan akun Minecraft
    pub player: Option<String>,
}

struct Staff {
    name: String,
    role: String,
}

fn ok(body: Value) -> Res {
    Ok(Out { status: 200, body, session: None, player: None })
}
fn fail(status: u16, msg: &str) -> Res {
    Ok(Out { status, body: json!({ "error": msg }), session: None, player: None })
}
fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{:02x}", x)).collect()
}
pub fn sha(s: &str) -> String {
    hex(&Sha256::digest(s.as_bytes()))
}
fn token() -> Result<String, Error> {
    let mut b = [0u8; 32];
    getrandom::getrandom(&mut b).map_err(|e| e.to_string())?;
    Ok(hex(&b))
}
/// Teks dari body: dirapikan dan dibatasi panjangnya.
fn text(v: &Value, key: &str, max: usize) -> String {
    v[key].as_str().unwrap_or("").trim().replace('\0', "").chars().take(max).collect()
}
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}
fn valid_name(s: &str) -> bool {
    (3..=16).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}

fn hash_password(pw: &str) -> Result<String, Error> {
    let mut b = [0u8; 16];
    getrandom::getrandom(&mut b).map_err(|e| e.to_string())?;
    let salt = SaltString::encode_b64(&b).map_err(|e| e.to_string())?;
    Ok(Argon2::default().hash_password(pw.as_bytes(), &salt).map_err(|e| e.to_string())?.to_string())
}
fn check_password(pw: &str, hash: &str) -> bool {
    PasswordHash::new(hash).map(|h| Argon2::default().verify_password(pw.as_bytes(), &h).is_ok()).unwrap_or(false)
}

impl Ctx {
    fn k(&self, key: &str) -> String {
        format!("{}{}", self.prefix, key)
    }

    /// Jalankan perintah Redis; args[1] selalu nama key dan otomatis diberi prefix.
    async fn q<T: FromRedisValue>(&self, args: &[&str]) -> Result<T, Error> {
        let mut cmd = redis::cmd(args[0]);
        cmd.arg(self.k(args[1]));
        for a in &args[2..] {
            cmd.arg(*a);
        }
        Ok(cmd.query_async(&mut self.db.clone()).await?)
    }

    /// true kalau masih di bawah batas
    async fn allow(&self, key: &str, max: i64, secs: u64) -> Result<bool, Error> {
        let key = format!("rl:{}", key);
        let n: i64 = self.q(&["INCR", &key]).await?;
        if n == 1 {
            let _: i64 = self.q(&["EXPIRE", &key, &secs.to_string()]).await?;
        }
        Ok(n <= max)
    }

    async fn user(&self, name: &str) -> Result<Option<Value>, Error> {
        let s: Option<String> = self.q(&["HGET", "users", &name.to_lowercase()]).await?;
        Ok(s.and_then(|s| serde_json::from_str(&s).ok()))
    }
    async fn save_user(&self, u: &Value) -> Result<(), Error> {
        let name = u["name"].as_str().unwrap_or("").to_lowercase();
        let _: i64 = self.q(&["HSET", "users", &name, &u.to_string()]).await?;
        Ok(())
    }

    async fn staff(&self, sid: Option<&str>) -> Result<Option<Staff>, Error> {
        let Some(sid) = sid.filter(|s| s.len() == 64) else { return Ok(None) };
        let raw: Option<String> = self.q(&["GET", &format!("sess:{}", sha(sid))]).await?;
        let Some(raw) = raw else { return Ok(None) };
        let (name, version) = raw.split_once(':').unwrap_or((&raw, ""));
        let Some(u) = self.user(name).await? else { return Ok(None) };
        // sesi gugur kalau akun dinonaktifkan atau password berubah
        if u["off"] == json!(true) || u["v"].as_u64().unwrap_or(0).to_string() != version {
            return Ok(None);
        }
        Ok(Some(Staff {
            name: u["name"].as_str().unwrap_or("").into(),
            role: u["role"].as_str().unwrap_or("admin").into(),
        }))
    }

    async fn new_session(&self, u: &Value) -> Result<String, Error> {
        let t = token()?;
        let val = format!("{}:{}", u["name"].as_str().unwrap_or("").to_lowercase(), u["v"].as_u64().unwrap_or(0));
        let _: String = self.q(&["SET", &format!("sess:{}", sha(&t)), &val, "EX", &SESSION_SECS.to_string()]).await?;
        Ok(t)
    }

    async fn log(&self, who: &str, what: &str) -> Result<(), Error> {
        let row = json!({ "at": now_ms(), "who": who, "what": what }).to_string();
        let _: i64 = self.q(&["LPUSH", "log", &row]).await?;
        let _: String = self.q(&["LTRIM", "log", "0", "299"]).await?;
        Ok(())
    }

    async fn ticket(&self, id: u64) -> Result<Option<HashMap<String, String>>, Error> {
        let t: HashMap<String, String> = self.q(&["HGETALL", &format!("t:{}", id)]).await?;
        Ok(if t.is_empty() { None } else { Some(t) })
    }

    async fn push(&self, id: u64, from: &str, name: &str, body: &str) -> Result<(), Error> {
        let at = now_ms();
        let row = json!({ "from": from, "name": name, "body": body, "at": at }).to_string();
        let _: i64 = self.q(&["RPUSH", &format!("tm:{}", id), &row]).await?;
        let at = at.to_string();
        if from == "system" {
            let _: i64 = self.q(&["HSET", &format!("t:{}", id), "updated", &at]).await?;
        } else {
            let _: i64 = self.q(&["HSET", &format!("t:{}", id), "updated", &at, "last", from]).await?;
        }
        let _: i64 = self.q(&["ZADD", "tickets", &at, &id.to_string()]).await?;
        Ok(())
    }

    /// Meta tiket + pesan mulai dari urutan `after`
    async fn chat(&self, id: u64, t: &HashMap<String, String>, after: u64) -> Result<Value, Error> {
        let rows: Vec<String> = self.q(&["LRANGE", &format!("tm:{}", id), &after.to_string(), "-1"]).await?;
        let msgs: Vec<Value> = rows.iter().filter_map(|r| serde_json::from_str(r).ok()).collect();
        Ok(json!({ "ticket": meta(id, t), "messages": msgs, "next": after + rows.len() as u64 }))
    }

    async fn notify(&self, payload: Value) {
        let Some(hook) = self.webhook.as_deref().filter(|h| h.starts_with("https://discord.com/api/webhooks/")) else { return };
        if let Ok(c) = reqwest::Client::builder().timeout(Duration::from_secs(5)).build() {
            let _ = c.post(hook).json(&payload).send().await;
        }
    }
}

/// Bagian tiket yang aman ditampilkan (tanpa kunci akses).
fn meta(id: u64, t: &HashMap<String, String>) -> Value {
    let g = |k: &str| t.get(k).cloned().unwrap_or_default();
    let n = |k: &str| g(k).parse::<u64>().unwrap_or(0);
    json!({ "id": id, "category": g("category"), "minecraft": g("minecraft"), "discord": g("discord"), "title": g("title"),
            "status": g("status"), "created": n("created"), "updated": n("updated"), "last": g("last") })
}
fn closed(t: &HashMap<String, String>) -> bool {
    matches!(t.get("status").map(String::as_str), Some("ditolak") | Some("selesai"))
}

/// Isi web hanya boleh teks/angka/boolean, dengan batas ukuran.
fn tidy(v: &Value, depth: u8) -> Option<Value> {
    match v {
        Value::String(s) if s.chars().count() <= 2000 => Some(json!(s.trim())),
        Value::Bool(_) => Some(v.clone()),
        Value::Array(a) if depth > 0 && a.len() <= 80 => {
            a.iter().map(|x| tidy(x, depth - 1)).collect::<Option<Vec<_>>>().map(Value::Array)
        }
        Value::Object(o) if depth > 0 && o.len() <= 20 => o
            .iter()
            .map(|(k, x)| tidy(x, depth - 1).map(|x| (k.clone(), x)))
            .collect::<Option<Map<_, _>>>()
            .map(Value::Object),
        _ => None,
    }
}
fn check_section(key: &str, v: &Value) -> Result<Value, &'static str> {
    let v = tidy(v, 5).ok_or("Isinya terlalu panjang atau formatnya salah.")?;
    if v.to_string().len() > 60_000 {
        return Err("Isinya terlalu besar.");
    }
    let shape = match key {
        "situs" | "rules" => v.is_object(),
        _ => v.is_array(),
    };
    if !shape {
        return Err("Format isi tidak cocok.");
    }
    if key == "situs" {
        let d = v["discord"].as_str().unwrap_or("");
        if !(d.starts_with("https://discord.gg/") || d.starts_with("https://discord.com/invite/")) {
            return Err("Link Discord harus diawali https://discord.gg/");
        }
        let ip = v["ip"].as_str().unwrap_or("");
        if ip.is_empty() || ip.len() > 100 || !ip.bytes().all(|c| c.is_ascii_alphanumeric() || b".-:".contains(&c)) {
            return Err("IP server tidak valid.");
        }
    }
    Ok(v)
}

/// Isi web untuk pengunjung (publik).
pub async fn content(c: &Ctx) -> Result<Value, Error> {
    let all: HashMap<String, String> = c.q(&["HGETALL", "content"]).await?;
    let mut o = Map::new();
    for (k, v) in all {
        if let Ok(v) = serde_json::from_str(&v) {
            o.insert(k, v);
        }
    }
    Ok(Value::Object(o))
}

pub async fn handle(c: &Ctx, sid: Option<&str>, b: &Value) -> Res {
    let op = b["op"].as_str().unwrap_or("");

    // ---------- tanpa login ----------
    match op {
        "login" => return login(c, b).await,
        "invite.info" | "invite.accept" => return invite_use(c, b, op == "invite.accept").await,
        "ticket.new" => return ticket_new(c, b).await,
        "link.use" => return link::enter(c, b).await,
        "link.me" | "link.logout" => return link::me(c, op == "link.logout").await,
        "ticket.view" | "ticket.say" => return ticket_public(c, b, op == "ticket.say").await,
        _ => {}
    }

    // ---------- staf (admin & dev) ----------
    let Some(me) = c.staff(sid).await? else { return fail(401, "Silakan login dulu.") };
    let id = b["id"].as_u64().unwrap_or(0);
    match op {
        "me" => return ok(json!({ "name": me.name, "role": me.role })),
        "logout" => {
            let _: i64 = c.q(&["DEL", &format!("sess:{}", sha(sid.unwrap_or("")))]).await?;
            return Ok(Out { status: 200, body: json!({ "ok": true }), session: Some(String::new()), player: None });
        }
        "password" => {
            if !c.allow(&format!("pw:{}", me.name.to_lowercase()), 10, 900).await? {
                return fail(429, "Terlalu banyak percobaan. Coba lagi 15 menit lagi.");
            }
            let Some(mut u) = c.user(&me.name).await? else { return fail(401, "Silakan login dulu.") };
            if !check_password(b["old"].as_str().unwrap_or(""), u["hash"].as_str().unwrap_or("")) {
                return fail(400, "Password lama salah.");
            }
            return set_password(c, &mut u, b, "mengganti password").await;
        }
        "tickets" => {
            let ids: Vec<u64> = c.q(&["ZREVRANGE", "tickets", "0", "199"]).await?;
            let mut pipe = redis::pipe();
            for i in &ids {
                pipe.cmd("HGETALL").arg(c.k(&format!("t:{}", i)));
            }
            let rows: Vec<HashMap<String, String>> =
                if ids.is_empty() { vec![] } else { pipe.query_async(&mut c.db.clone()).await? };
            let list: Vec<Value> = ids.iter().zip(&rows).filter(|(_, t)| !t.is_empty()).map(|(i, t)| meta(*i, t)).collect();
            return ok(json!({ "tickets": list }));
        }
        "ticket.open" | "ticket.reply" | "ticket.status" => {
            let Some(mut t) = c.ticket(id).await? else { return fail(404, "Tiket tidak ditemukan.") };
            if op == "ticket.reply" {
                let body = text(b, "body", 1500);
                if body.is_empty() {
                    return fail(400, "Pesan masih kosong.");
                }
                let n: i64 = c.q(&["LLEN", &format!("tm:{}", id)]).await?;
                if n >= MAX_MESSAGES {
                    return fail(400, "Tiket ini sudah penuh. Minta pemain membuat tiket baru.");
                }
                c.push(id, "staff", &me.name, &body).await?;
            }
            if op == "ticket.status" {
                let s = text(b, "status", 20);
                let Some((key, label)) = STATUSES.iter().find(|x| x.0 == s) else { return fail(400, "Status tidak dikenal.") };
                if t.get("status").map(String::as_str) != Some(*key) {
                    let _: i64 = c.q(&["HSET", &format!("t:{}", id), "status", key]).await?;
                    c.push(id, "system", &me.name, &format!("Status diubah menjadi {}", label)).await?;
                    c.log(&me.name, &format!("mengubah tiket #{} menjadi {}", id, label)).await?;
                }
            }
            if op != "ticket.open" {
                t = c.ticket(id).await?.unwrap_or(t);
            }
            return ok(c.chat(id, &t, b["after"].as_u64().unwrap_or(0)).await?);
        }
        "content.save" | "content.reset" => {
            let key = text(b, "section", 20);
            if !SECTIONS.contains(&key.as_str()) {
                return fail(400, "Bagian web tidak dikenal.");
            }
            if op == "content.reset" {
                let _: i64 = c.q(&["HDEL", "content", &key]).await?;
                c.log(&me.name, &format!("mengembalikan bagian {} ke bawaan", key)).await?;
            } else {
                match check_section(&key, &b["value"]) {
                    Err(m) => return fail(400, m),
                    Ok(v) => {
                        let _: i64 = c.q(&["HSET", "content", &key, &v.to_string()]).await?;
                    }
                }
                c.log(&me.name, &format!("mengubah bagian web: {}", key)).await?;
            }
            return ok(json!({ "ok": true }));
        }
        "content" => return ok(content(c).await?),
        _ => {}
    }

    // ---------- khusus dev ----------
    if me.role != "dev" {
        return fail(403, "Hanya dev yang bisa membuka bagian ini.");
    }
    let target = text(b, "name", 16);
    match op {
        "users" => {
            let all: HashMap<String, String> = c.q(&["HGETALL", "users"]).await?;
            let mut list: Vec<Value> = all
                .values()
                .filter_map(|s| serde_json::from_str::<Value>(s).ok())
                .map(|u| json!({ "name": u["name"], "role": u["role"], "off": u["off"] == json!(true) }))
                .collect();
            list.sort_by_key(|u| u["name"].as_str().unwrap_or("").to_lowercase());
            ok(json!({ "users": list }))
        }
        "user.invite" => {
            if !valid_name(&target) {
                return fail(400, "Nama 3–16 karakter (huruf, angka, _).");
            }
            let existing = c.user(&target).await?;
            // akun lama: link hanya untuk membuat password baru, role tidak berubah
            let (name, role) = match &existing {
                Some(u) => (u["name"].as_str().unwrap_or("").to_string(), u["role"].as_str().unwrap_or("admin").to_string()),
                None => (target, if b["role"] == "dev" { "dev".into() } else { "admin".to_string() }),
            };
            let t = token()?;
            let v = json!({ "name": name, "role": role }).to_string();
            let _: String = c.q(&["SET", &format!("inv:{}", sha(&t)), &v, "EX", &INVITE_SECS.to_string()]).await?;
            c.log(&me.name, &format!("membuat link {} untuk {} ({})", if existing.is_some() { "password baru" } else { "undangan" }, name, role)).await?;
            ok(json!({ "token": t, "name": name, "reset": existing.is_some() }))
        }
        "user.off" | "user.delete" => {
            let Some(mut u) = c.user(&target).await? else { return fail(404, "Akun tidak ditemukan.") };
            if target.eq_ignore_ascii_case(&me.name) {
                return fail(400, "Kamu tidak bisa menonaktifkan akunmu sendiri.");
            }
            if op == "user.delete" {
                let _: i64 = c.q(&["HDEL", "users", &target.to_lowercase()]).await?;
                c.log(&me.name, &format!("menghapus akun {}", target)).await?;
            } else {
                let off = b["off"] == json!(true);
                u["off"] = json!(off);
                u["v"] = json!(u["v"].as_u64().unwrap_or(0) + 1);
                c.save_user(&u).await?;
                c.log(&me.name, &format!("{} akun {}", if off { "menonaktifkan" } else { "mengaktifkan" }, target)).await?;
            }
            ok(json!({ "ok": true }))
        }
        "ticket.delete" => {
            if c.ticket(id).await?.is_none() {
                return fail(404, "Tiket tidak ditemukan.");
            }
            let _: i64 = c.q(&["DEL", &format!("t:{}", id)]).await?;
            let _: i64 = c.q(&["DEL", &format!("tm:{}", id)]).await?;
            let _: i64 = c.q(&["ZREM", "tickets", &id.to_string()]).await?;
            c.log(&me.name, &format!("menghapus tiket #{}", id)).await?;
            ok(json!({ "ok": true }))
        }
        "log" => {
            let rows: Vec<String> = c.q(&["LRANGE", "log", "0", "199"]).await?;
            ok(json!({ "log": rows.iter().filter_map(|r| serde_json::from_str(r).ok()).collect::<Vec<Value>>() }))
        }
        "backup" => {
            let ids: Vec<u64> = c.q(&["ZREVRANGE", "tickets", "0", "-1"]).await?;
            let mut list = vec![];
            for i in ids {
                if let Some(t) = c.ticket(i).await? {
                    list.push(c.chat(i, &t, 0).await?);
                }
            }
            ok(json!({ "at": now_ms(), "content": content(c).await?, "tickets": list }))
        }
        _ => fail(400, "Aksi tidak dikenal."),
    }
}

async fn login(c: &Ctx, b: &Value) -> Res {
    let name = text(b, "name", 16).to_lowercase();
    let pw = b["password"].as_str().unwrap_or("");
    let pair = format!("li:{}:{}", name, c.ip);
    if !c.allow(&pair, 8, 900).await? || !c.allow(&format!("lip:{}", c.ip), 40, 900).await? {
        return fail(429, "Terlalu banyak percobaan login. Coba lagi 15 menit lagi.");
    }
    let u = c.user(&name).await?;
    let good = match &u {
        Some(u) if pw.len() <= 200 => check_password(pw, u["hash"].as_str().unwrap_or("")) && u["off"] != json!(true),
        _ => {
            hash_password("samakan waktu respons")?; // supaya nama yang tidak ada tidak ketahuan
            false
        }
    };
    let Some(u) = u.filter(|_| good) else { return fail(401, "Nama atau password salah.") };
    let _: i64 = c.q(&["DEL", &format!("rl:{}", pair)]).await?;
    let s = c.new_session(&u).await?;
    Ok(Out { status: 200, body: json!({ "name": u["name"], "role": u["role"] }), session: Some(s), player: None })
}

async fn set_password(c: &Ctx, u: &mut Value, b: &Value, what: &str) -> Res {
    let pw = b["password"].as_str().unwrap_or("");
    if pw.chars().count() < 10 || pw.len() > 200 {
        return fail(400, "Password minimal 10 karakter.");
    }
    if pw.to_lowercase().contains(&u["name"].as_str().unwrap_or("").to_lowercase()) {
        return fail(400, "Password tidak boleh berisi nama akunmu.");
    }
    u["hash"] = json!(hash_password(pw)?);
    u["v"] = json!(u["v"].as_u64().unwrap_or(0) + 1);
    c.save_user(u).await?;
    c.log(u["name"].as_str().unwrap_or(""), what).await?;
    let s = c.new_session(u).await?;
    Ok(Out { status: 200, body: json!({ "name": u["name"], "role": u["role"] }), session: Some(s), player: None })
}

async fn invite_use(c: &Ctx, b: &Value, accept: bool) -> Res {
    if !c.allow(&format!("inv:{}", c.ip), 30, 900).await? {
        return fail(429, "Terlalu banyak percobaan. Coba lagi nanti.");
    }
    let h = sha(&text(b, "token", 100));
    let raw: Option<String> = c.q(&["GET", &format!("inv:{}", h)]).await?;
    let mut inv: Option<Value> = raw.and_then(|r| serde_json::from_str(&r).ok());
    let users: i64 = c.q(&["HLEN", "users"]).await?;
    let first = inv.is_none() && users == 0 && c.setup_hash.len() == 64 && same(&h, &c.setup_hash);
    if first {
        inv = Some(json!({ "name": "NotedHere", "role": "dev" }));
    }
    let Some(inv) = inv else { return fail(404, "Link ini sudah dipakai atau kedaluwarsa. Minta link baru ke dev.") };
    if !accept {
        return ok(json!({ "name": inv["name"], "role": inv["role"] }));
    }
    let name = inv["name"].as_str().unwrap_or("");
    let mut u = match c.user(name).await? {
        Some(u) => u,
        None => json!({ "name": name, "role": inv["role"], "v": 0, "off": false }),
    };
    let out = set_password(c, &mut u, b, "membuat password lewat link").await?;
    if out.status == 200 && !first {
        let _: i64 = c.q(&["DEL", &format!("inv:{}", h)]).await?; // sekali pakai
    }
    Ok(out)
}

async fn ticket_new(c: &Ctx, b: &Value) -> Res {
    if !text(b, "website", 200).is_empty() {
        return fail(400, "Tiket ditolak."); // kolom jebakan bot
    }
    if b["elapsed"].as_u64().unwrap_or(0) < 4000 {
        return fail(400, "Terlalu cepat. Periksa lagi isian tiketmu, lalu kirim ulang.");
    }
    let cat = text(b, "category", 20);
    let Some((_, cat_name, color)) = CATEGORIES.iter().find(|x| x.0 == cat) else { return fail(400, "Pilih kategori tiket.") };
    let (mc, dc) = (text(b, "minecraft", 16), text(b, "discord", 40));
    let (title, detail, proof) = (text(b, "title", 80), text(b, "detail", 1500), text(b, "proof", 300));
    if !valid_name(&mc) {
        return fail(400, "Nama Minecraft 3–16 karakter (huruf, angka, _).");
    }
    if dc.chars().count() < 2 {
        return fail(400, "Isi username Discord kamu.");
    }
    if title.chars().count() < 5 {
        return fail(400, "Judul minimal 5 karakter.");
    }
    if detail.chars().count() < 20 {
        return fail(400, "Jelaskan masalahnya minimal 20 karakter.");
    }
    if !proof.is_empty() && !proof.starts_with("https://") && !proof.starts_with("http://") {
        return fail(400, "Link bukti harus diawali https://");
    }
    if !c.allow(&format!("new:{}", c.ip), 5, 3600).await? {
        return fail(429, "Kamu sudah mengirim banyak tiket. Coba lagi satu jam lagi.");
    }

    let id: u64 = c.q(&["INCR", "tseq"]).await?;
    let key = token()?;
    let at = now_ms().to_string();
    let _: i64 = c
        .q(&["HSET", &format!("t:{}", id), "key", &sha(&key), "category", &cat, "minecraft", &mc, "discord", &dc,
             "title", &title, "status", "terbuka", "created", &at])
        .await?;
    let body = if proof.is_empty() { detail.clone() } else { format!("{}\n\nBukti: {}", detail, proof) };
    c.push(id, "user", &mc, &body).await?;

    let quiet = |s: &str| s.replace('@', "@\u{200b}");
    c.notify(json!({
        "username": "Tiket Website", "allowed_mentions": { "parse": [] },
        "embeds": [{
            "title": format!("#{} · {} · {}", id, cat_name, quiet(&title)), "url": format!("{}/panel#tiket={}", c.site, id),
            "description": quiet(&detail), "color": color,
            "fields": [
                { "name": "Nama Minecraft", "value": mc, "inline": true },
                { "name": "Discord", "value": quiet(&dc), "inline": true },
                { "name": "Bukti", "value": if proof.is_empty() { "-".into() } else { quiet(&proof) } },
            ],
            "footer": { "text": "Klik judul untuk menjawab di dashboard" }
        }]
    }))
    .await;
    ok(json!({ "id": id, "key": key }))
}

async fn ticket_public(c: &Ctx, b: &Value, say: bool) -> Res {
    let id = b["id"].as_u64().unwrap_or(0);
    let t = c.ticket(id).await?;
    let given = sha(&text(b, "key", 100));
    let Some(mut t) = t.filter(|t| t.get("key").is_some_and(|k| same(k, &given))) else {
        if !c.allow(&format!("tk:{}", c.ip), 60, 900).await? {
            return fail(429, "Terlalu banyak percobaan. Coba lagi nanti.");
        }
        return fail(404, "Tiket tidak ditemukan, atau link-nya salah.");
    };
    if say {
        let body = text(b, "body", 1500);
        if body.is_empty() {
            return fail(400, "Pesan masih kosong.");
        }
        if closed(&t) {
            return fail(400, "Tiket ini sudah ditutup. Buat tiket baru kalau masih butuh bantuan.");
        }
        let n: i64 = c.q(&["LLEN", &format!("tm:{}", id)]).await?;
        if n >= MAX_MESSAGES || !c.allow(&format!("say:{}", id), 15, 300).await? {
            return fail(429, "Terlalu banyak pesan. Tunggu balasan staf dulu ya.");
        }
        let was_staff = t.get("last").map(String::as_str) == Some("staff");
        let mc = t.get("minecraft").cloned().unwrap_or_default();
        c.push(id, "user", &mc, &body).await?;
        if was_staff {
            let short: String = body.replace('@', "@\u{200b}").chars().take(300).collect();
            c.notify(json!({ "username": "Tiket Website", "allowed_mentions": { "parse": [] },
                "content": format!("**{}** membalas tiket #{}: {}\n<{}/panel#tiket={}>", mc, id, short, c.site, id) }))
                .await;
        }
        t = c.ticket(id).await?.unwrap_or(t);
    }
    ok(c.chat(id, &t, b["after"].as_u64().unwrap_or(0)).await?)
}

/// Tes alur lengkap memakai Redis sungguhan dengan prefix acak: `cargo test`. Dilewati kalau REDIS_URL kosong.
#[cfg(test)]
mod tests {
    use super::*;

    async fn run(c: &Ctx, sid: Option<&str>, b: Value) -> Out {
        handle(c, sid, &b).await.unwrap()
    }

    pub async fn ctx() -> Option<(Ctx, String)> {
        let url = std::env::var("REDIS_URL").ok()?;
        let db = connect(&url).await.unwrap();
        let prefix = format!("test:{}:", &token().unwrap()[..12]);
        Some((Ctx { db, prefix, ip: "1.1.1.1".into(), player: None, setup_hash: sha("awal"), webhook: None, site: "x".into() }, url))
    }

    /// Hapus data tes (hanya key dengan prefix acak ini)
    pub async fn clean(url: &str, prefix: &str) {
        let mut db = connect(url).await.unwrap();
        let mut cur = 0u64;
        loop {
            let (next, keys): (u64, Vec<String>) =
                redis::cmd("SCAN").arg(cur).arg("MATCH").arg(format!("{}*", prefix)).arg("COUNT").arg(500).query_async(&mut db).await.unwrap();
            for k in keys {
                let _: i64 = redis::cmd("DEL").arg(k).query_async(&mut db).await.unwrap();
            }
            cur = next;
            if cur == 0 { break; }
        }
    }

    #[tokio::test]
    async fn alur_lengkap() {
        let Some((c, url)) = ctx().await else { return };
        let prefix = c.prefix.clone();
        let result = tokio::spawn(async move {
            // tanpa login semua aksi staf ditolak
            for op in ["me", "tickets", "ticket.open", "ticket.reply", "ticket.status", "content.save", "content", "users", "user.invite", "log", "backup", "ticket.delete", "password", "ngawur"] {
                assert_eq!(run(&c, None, json!({ "op": op, "id": 1 })).await.status, 401, "{op}");
            }
            // akun dev pertama
            assert_eq!(run(&c, None, json!({ "op": "invite.accept", "token": "salah", "password": "kuda-terbang-9" })).await.status, 404);
            assert_eq!(run(&c, None, json!({ "op": "invite.accept", "token": "awal", "password": "pendek" })).await.status, 400);
            assert_eq!(run(&c, None, json!({ "op": "invite.accept", "token": "awal", "password": "notedhere-12345" })).await.status, 400);
            let o = run(&c, None, json!({ "op": "invite.accept", "token": "awal", "password": "kuda-terbang-9" })).await;
            assert_eq!((o.status, o.body["role"].as_str()), (200, Some("dev")));
            let dev = o.session.unwrap();
            assert_eq!(run(&c, None, json!({ "op": "invite.accept", "token": "awal", "password": "kuda-terbang-9" })).await.status, 404);
            // undang admin, link sekali pakai
            let o = run(&c, Some(&dev), json!({ "op": "user.invite", "name": "Brezein", "role": "admin" })).await;
            let inv = o.body["token"].as_str().unwrap().to_string();
            let o = run(&c, None, json!({ "op": "invite.accept", "token": inv, "password": "ikan-lompat-77" })).await;
            let adm = o.session.unwrap();
            assert_eq!(run(&c, None, json!({ "op": "invite.info", "token": inv })).await.status, 404);
            // admin tidak bisa aksi dev
            for op in ["users", "user.invite", "user.off", "user.delete", "log", "backup", "ticket.delete"] {
                assert_eq!(run(&c, Some(&adm), json!({ "op": op, "name": "NotedHere", "id": 1 })).await.status, 403, "{op}");
            }
            // login benar/salah
            assert_eq!(run(&c, None, json!({ "op": "login", "name": "brezein", "password": "x" })).await.status, 401);
            assert_eq!(run(&c, None, json!({ "op": "login", "name": "hantu", "password": "x" })).await.status, 401);
            assert_eq!(run(&c, None, json!({ "op": "login", "name": "BREZEIN", "password": "ikan-lompat-77" })).await.status, 200);
            // tiket
            let mut t = json!({ "op": "ticket.new", "category": "banding", "minecraft": "Steve_1", "discord": "steve", "title": "Minta unban", "detail": "Saya merasa tidak melanggar aturan apa pun.", "proof": "", "elapsed": 9000 });
            let o = run(&c, None, t.clone()).await;
            assert_eq!(o.status, 200);
            let (id, key) = (o.body["id"].as_u64().unwrap(), o.body["key"].as_str().unwrap().to_string());
            assert_eq!(run(&c, None, json!({ "op": "ticket.view", "id": id, "key": "salah" })).await.status, 404);
            assert_eq!(run(&c, None, json!({ "op": "ticket.view", "id": id })).await.status, 404);
            assert_eq!(run(&c, None, json!({ "op": "ticket.say", "id": id, "key": "salah", "body": "x" })).await.status, 404);
            let o = run(&c, Some(&adm), json!({ "op": "ticket.reply", "id": id, "body": "Halo, kami cek dulu ya", "after": 1 })).await;
            assert_eq!(o.body["messages"][0]["name"], "Brezein");
            assert_eq!(o.body["ticket"]["last"], "staff");
            let o = run(&c, None, json!({ "op": "ticket.say", "id": id, "key": key, "body": "Terima kasih", "after": 0 })).await;
            assert_eq!(o.body["messages"].as_array().unwrap().len(), 3);
            assert!(!o.body.to_string().contains(&sha(&key)), "kunci bocor");
            let o = run(&c, Some(&adm), json!({ "op": "ticket.status", "id": id, "status": "diterima", "after": 3 })).await;
            assert_eq!(o.body["messages"][0]["from"], "system");
            assert_eq!(run(&c, None, json!({ "op": "ticket.say", "id": id, "key": key, "body": "ok" })).await.status, 200);
            run(&c, Some(&adm), json!({ "op": "ticket.status", "id": id, "status": "selesai" })).await;
            assert_eq!(run(&c, None, json!({ "op": "ticket.say", "id": id, "key": key, "body": "lagi" })).await.status, 400);
            let o = run(&c, Some(&adm), json!({ "op": "tickets" })).await;
            assert_eq!(o.body["tickets"][0]["status"], "selesai");
            assert!(!o.body.to_string().contains(&sha(&key)), "kunci bocor di daftar");
            for _ in 0..4 { assert_eq!(run(&c, None, t.clone()).await.status, 200); }
            assert_eq!(run(&c, None, t.clone()).await.status, 429);
            t["website"] = json!("bot");
            assert_eq!(run(&c, None, t).await.status, 400);
            // isi web
            let situs = json!({ "ip": "ricklecity.my.id", "discord": "https://discord.gg/abc", "sub": "Halo" });
            assert_eq!(run(&c, Some(&adm), json!({ "op": "content.save", "section": "situs", "value": situs })).await.status, 200);
            assert_eq!(content(&c).await.unwrap()["situs"]["sub"], "Halo");
            assert_eq!(run(&c, Some(&adm), json!({ "op": "content.save", "section": "situs", "value": { "ip": "a", "discord": "javascript:alert(1)" } })).await.status, 400);
            assert_eq!(run(&c, Some(&adm), json!({ "op": "content.save", "section": "users", "value": [] })).await.status, 400);
            assert_eq!(run(&c, Some(&adm), json!({ "op": "content.save", "section": "team", "value": "x" })).await.status, 400);
            assert_eq!(run(&c, Some(&adm), json!({ "op": "content.reset", "section": "situs" })).await.status, 200);
            assert!(content(&c).await.unwrap()["situs"].is_null());
            // ganti password: sesi lama gugur
            assert_eq!(run(&c, Some(&adm), json!({ "op": "password", "old": "salah", "password": "burung-malam-5" })).await.status, 400);
            let o = run(&c, Some(&adm), json!({ "op": "password", "old": "ikan-lompat-77", "password": "burung-malam-5" })).await;
            let adm2 = o.session.unwrap();
            assert_eq!(run(&c, Some(&adm), json!({ "op": "me" })).await.status, 401);
            assert_eq!(run(&c, Some(&adm2), json!({ "op": "me" })).await.status, 200);
            // akun dimatikan: langsung keluar dan tidak bisa login
            assert_eq!(run(&c, Some(&dev), json!({ "op": "user.off", "name": "NotedHere", "off": true })).await.status, 400);
            assert_eq!(run(&c, Some(&dev), json!({ "op": "user.off", "name": "Brezein", "off": true })).await.status, 200);
            assert_eq!(run(&c, Some(&adm2), json!({ "op": "me" })).await.status, 401);
            assert_eq!(run(&c, None, json!({ "op": "login", "name": "Brezein", "password": "burung-malam-5" })).await.status, 401);
            // batas percobaan login
            for _ in 0..8 { run(&c, None, json!({ "op": "login", "name": "NotedHere", "password": "x" })).await; }
            assert_eq!(run(&c, None, json!({ "op": "login", "name": "NotedHere", "password": "kuda-terbang-9" })).await.status, 429);
            // hapus, backup, logout
            assert_eq!(run(&c, Some(&dev), json!({ "op": "ticket.delete", "id": id })).await.status, 200);
            assert_eq!(run(&c, None, json!({ "op": "ticket.view", "id": id, "key": key })).await.status, 404);
            assert_eq!(run(&c, Some(&dev), json!({ "op": "backup" })).await.body["tickets"].as_array().unwrap().len(), 4);
            assert!(run(&c, Some(&dev), json!({ "op": "log" })).await.body["log"].as_array().unwrap().len() > 5);
            assert_eq!(run(&c, Some(&dev), json!({ "op": "logout" })).await.session.as_deref(), Some(""));
            assert_eq!(run(&c, Some(&dev), json!({ "op": "me" })).await.status, 401);
        })
        .await;

        clean(&url, &prefix).await;
        result.unwrap();
    }
}

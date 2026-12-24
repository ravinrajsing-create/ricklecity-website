//! Link akun Minecraft ke website: /linkweb di server main memberi kode 6 digit yang diketik pemain di /link.
//! Aksi `server.*` hanya untuk server Minecraft (header Authorization, diperiksa di api/panel.rs).

use super::*;

const CODE_SECS: &str = "300";
const PLAYER_SECS: u64 = 30 * 86_400;

fn uuid(v: &Value) -> Option<String> {
    let s = v["uuid"].as_str().unwrap_or("").to_lowercase();
    (s.len() == 36 && s.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')).then_some(s)
}

/// 1 EXP = 1 menit bermain. Level n butuh 30 x (n-1)^2 menit: lv 2 = 30 menit, lv 5 = 8 jam, lv 10 = 40 jam.
fn level(exp: u64) -> (u64, u64, u64) {
    let need = |n: u64| 30 * (n - 1) * (n - 1);
    let mut n = 1;
    while need(n + 1) <= exp {
        n += 1;
    }
    (n, need(n), need(n + 1))
}

fn profile(p: &HashMap<String, String>) -> Value {
    let exp = p.get("minutes").and_then(|m| m.parse().ok()).unwrap_or(0);
    let (n, from, to) = level(exp);
    json!({ "name": p.get("name"), "minutes": exp, "exp": exp, "level": n, "from": from, "to": to,
            "bike": p.get("bike").is_some(), "seen": p.get("seen").and_then(|s| s.parse::<u64>().ok()) })
}

pub async fn server(c: &Ctx, b: &Value) -> Res {
    match b["op"].as_str().unwrap_or("") {
        "server.code" => {
            let (Some(id), name) = (uuid(b), text(b, "name", 16)) else { return fail(400, "UUID tidak valid.") };
            if !valid_name(&name) {
                return fail(400, "Nama tidak valid.");
            }
            if !c.allow(&format!("code:{}", id), 10, 900).await? {
                return fail(429, "Terlalu sering meminta kode. Coba lagi 15 menit lagi.");
            }
            let old: Option<String> = c.q(&["GET", &format!("lc:{}", id)]).await?;
            if let Some(old) = old {
                let _: i64 = c.q(&["DEL", &format!("code:{}", old)]).await?;
            }
            let who = json!({ "uuid": id, "name": name, "minutes": b["minutes"].as_u64().unwrap_or(0) }).to_string();
            for _ in 0..8 {
                let mut r = [0u8; 8];
                getrandom::getrandom(&mut r).map_err(|e| e.to_string())?;
                let code = format!("{:06}", u64::from_le_bytes(r) % 1_000_000);
                let set: Option<String> = c.q(&["SET", &format!("code:{}", code), &who, "NX", "EX", CODE_SECS]).await?;
                if set.is_some() {
                    let _: String = c.q(&["SET", &format!("lc:{}", id), &code, "EX", CODE_SECS]).await?;
                    let linked: bool = c.q(&["EXISTS", &format!("pl:{}", id)]).await?;
                    return ok(json!({ "code": code, "expires": 300, "linked": linked }));
                }
            }
            fail(503, "Kode belum bisa dibuat. Coba lagi.")
        }
        "server.sync" => {
            let list: Vec<(String, &Value)> = b["players"]
                .as_array()
                .map(|a| a.iter().take(100).filter_map(|p| uuid(p).map(|u| (u, p))).collect())
                .unwrap_or_default();
            if !list.is_empty() {
                let mut has = redis::pipe();
                for (u, _) in &list {
                    has.cmd("EXISTS").arg(c.k(&format!("pl:{}", u)));
                }
                let has: Vec<bool> = has.query_async(&mut c.db.clone()).await?;
                let mut set = redis::pipe();
                let mut any = false;
                for ((u, p), _) in list.iter().zip(&has).filter(|(_, h)| **h) {
                    let name = text(p, "name", 16);
                    if valid_name(&name) {
                        any = true;
                        set.cmd("HSET").arg(c.k(&format!("pl:{}", u))).arg("name").arg(name)
                            .arg("minutes").arg(p["minutes"].as_u64().unwrap_or(0)).arg("seen").arg(now_ms());
                    }
                }
                if any {
                    let _: Vec<i64> = set.query_async(&mut c.db.clone()).await?;
                }
            }
            let wait: HashMap<String, String> = c.q(&["HGETALL", "reward"]).await?;
            ok(json!({ "rewards": wait.iter().map(|(u, n)| json!({ "uuid": u, "name": n })).collect::<Vec<_>>() }))
        }
        "server.rewarded" => {
            for u in b["uuids"].as_array().map(|a| a.iter().take(100).collect::<Vec<_>>()).unwrap_or_default() {
                let Some(id) = uuid(&json!({ "uuid": u })) else { continue };
                let n: i64 = c.q(&["HDEL", "reward", &id]).await?;
                if n == 1 && c.q::<bool>(&["EXISTS", &format!("pl:{}", id)]).await? {
                    let _: i64 = c.q(&["HSET", &format!("pl:{}", id), "bike", "1"]).await?;
                }
            }
            ok(json!({ "ok": true }))
        }
        "server.unlink" => {
            let Some(id) = uuid(b) else { return fail(400, "UUID tidak valid.") };
            let _: i64 = c.q(&["DEL", &format!("pl:{}", id)]).await?;
            ok(json!({ "ok": true }))
        }
        _ => fail(400, "Aksi tidak dikenal."),
    }
}

/// Pemain mengetik kode dari dialog /linkweb.
pub async fn enter(c: &Ctx, b: &Value) -> Res {
    // kode cuma 6 digit, jadi tebakan dibatasi per IP dan untuk seluruh web
    if !c.allow(&format!("link:{}", c.ip), 8, 900).await? || !c.allow("link", 400, 900).await? {
        return fail(429, "Terlalu banyak percobaan. Coba lagi 15 menit lagi.");
    }
    let code: String = text(b, "code", 20).chars().filter(char::is_ascii_digit).collect();
    let raw: Option<String> = if code.len() == 6 { c.q(&["GETDEL", &format!("code:{}", code)]).await? } else { None };
    let Some(who) = raw.and_then(|r| serde_json::from_str::<Value>(&r).ok()) else {
        return fail(404, "Kode salah atau sudah kedaluwarsa. Ketik /linkweb lagi di server untuk kode baru.");
    };
    let (id, name) = (who["uuid"].as_str().unwrap_or(""), who["name"].as_str().unwrap_or(""));
    let key = format!("pl:{}", id);
    let _: i64 = c.q(&["HSET", &key, "name", name, "minutes", &who["minutes"].to_string(), "seen", &now_ms().to_string()]).await?;
    // `bikes` tidak pernah dihapus, jadi hadiah sepeda hanya sekali walau link diputus lalu disambung lagi
    let first: i64 = c.q(&["SADD", "bikes", id]).await?;
    if first == 1 {
        let _: i64 = c.q(&["HSET", "reward", id, name]).await?;
    } else if !c.q::<bool>(&["HEXISTS", "reward", id]).await? {
        let _: i64 = c.q(&["HSET", &key, "bike", "1"]).await?;
    }
    let t = token()?;
    let _: String = c.q(&["SET", &format!("ps:{}", sha(&t)), id, "EX", &PLAYER_SECS.to_string()]).await?;
    let p: HashMap<String, String> = c.q(&["HGETALL", &key]).await?;
    Ok(Out { status: 200, body: profile(&p), session: None, player: Some(t) })
}

pub async fn me(c: &Ctx, logout: bool) -> Res {
    let sess = c.player.as_deref().filter(|s| s.len() == 64).map(|s| format!("ps:{}", sha(s)));
    if let Some(s) = sess {
        if logout {
            let _: i64 = c.q(&["DEL", &s]).await?;
        } else if let Some(id) = c.q::<Option<String>>(&["GET", &s]).await? {
            let p: HashMap<String, String> = c.q(&["HGETALL", &format!("pl:{}", id)]).await?;
            if !p.is_empty() {
                return ok(profile(&p));
            }
        }
    }
    let status = if logout { 200 } else { 401 };
    Ok(Out { status, body: json!({ "error": "Akun belum terhubung." }), session: None, player: Some(String::new()) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hitung_level() {
        assert_eq!(level(0), (1, 0, 30));
        assert_eq!(level(29).0, 1);
        assert_eq!(level(30), (2, 30, 120));
        assert_eq!(level(480).0, 5);
        assert_eq!(level(2430).0, 10);
    }

    #[tokio::test]
    async fn alur_link() {
        let Some((mut c, url)) = crate::tests::ctx().await else { return };
        let prefix = c.prefix.clone();
        let r = tokio::spawn(async move {
            let u = "11111111-2222-3333-4444-555555555555";
            assert_eq!(handle(&c, None, &json!({ "op": "server.code", "uuid": u, "name": "Steve" })).await.unwrap().status, 401);
            assert_eq!(server(&c, &json!({ "op": "server.code", "uuid": "x", "name": "Steve" })).await.unwrap().status, 400);
            let ask = json!({ "op": "server.code", "uuid": u, "name": "Steve", "minutes": 100 });
            let a = server(&c, &ask).await.unwrap().body;
            let b = server(&c, &ask).await.unwrap().body;
            assert_eq!(b["linked"], false);
            let (a, code) = (a["code"].as_str().unwrap(), b["code"].as_str().unwrap());
            assert_eq!(code.len(), 6);
            let put = |x: &str| json!({ "op": "link.use", "code": x });
            if a != code {
                assert_eq!(handle(&c, None, &put(a)).await.unwrap().status, 404, "kode lama harus mati");
            }
            let o = handle(&c, None, &put(&format!("{} {}", &code[..3], &code[3..]))).await.unwrap();
            assert_eq!((o.status, o.body["level"].as_u64(), o.body["bike"].as_bool()), (200, Some(2), Some(false)));
            assert_eq!(handle(&c, None, &put(code)).await.unwrap().status, 404, "kode sekali pakai");
            assert_eq!(handle(&c, None, &json!({ "op": "link.me" })).await.unwrap().status, 401);
            c.player = o.player;
            // sesi pemain tidak memberi akses staf
            assert_eq!(handle(&c, c.player.as_deref(), &json!({ "op": "tickets" })).await.unwrap().status, 401);
            let sync = json!({ "op": "server.sync", "players": [{ "uuid": u, "name": "Steve", "minutes": 500 }, { "uuid": "99999999-2222-3333-4444-555555555555", "name": "Lain", "minutes": 9 }] });
            assert_eq!(server(&c, &sync).await.unwrap().body["rewards"][0]["name"], "Steve");
            assert_eq!(handle(&c, None, &json!({ "op": "link.me" })).await.unwrap().body["level"], 5);
            server(&c, &json!({ "op": "server.rewarded", "uuids": [u] })).await.unwrap();
            assert!(server(&c, &sync).await.unwrap().body["rewards"].as_array().unwrap().is_empty());
            assert_eq!(handle(&c, None, &json!({ "op": "link.me" })).await.unwrap().body["bike"], true);
            // putus lalu sambung lagi: tidak dapat sepeda kedua
            server(&c, &json!({ "op": "server.unlink", "uuid": u })).await.unwrap();
            assert_eq!(handle(&c, None, &json!({ "op": "link.me" })).await.unwrap().status, 401);
            let n = server(&c, &ask).await.unwrap().body["code"].as_str().unwrap().to_string();
            let o = handle(&c, None, &put(&n)).await.unwrap();
            assert_eq!(o.body["bike"], true);
            assert!(server(&c, &sync).await.unwrap().body["rewards"].as_array().unwrap().is_empty());
            c.player = o.player;
            handle(&c, None, &json!({ "op": "link.logout" })).await.unwrap();
            assert_eq!(handle(&c, None, &json!({ "op": "link.me" })).await.unwrap().status, 401);
            for _ in 0..8 { handle(&c, None, &put("000000")).await.unwrap(); }
            assert_eq!(handle(&c, None, &put("000000")).await.unwrap().status, 429);
        })
        .await;
        crate::tests::clean(&url, &prefix).await;
        r.unwrap();
    }
}

/*
 * /api/status — dijalankan Vercel sebagai serverless function.
 * Mengambil langsung:
 *   1. Status server Minecraft (Server List Ping ke server utama lewat record SRV)
 *   2. Jumlah member & online Discord (dari link undangan)
 * Hasil di-cache 30 detik di Vercel supaya server tidak dibanjiri ping.
 */
const net = require("net");
const dns = require("dns").promises;

const MC_HOST = process.env.MC_HOST || "ricklecity.my.id";
const DISCORD_INVITE = process.env.DISCORD_INVITE || "mXku54HCy";

function varint(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
}

function readVarint(buf, offset) {
  let n = 0, shift = 0, b;
  do {
    if (offset >= buf.length) return null;
    b = buf[offset++];
    n |= (b & 0x7f) << shift;
    shift += 7;
  } while (b & 0x80);
  return { value: n, offset };
}

async function resolveTarget(host) {
  try {
    const srv = await dns.resolveSrv("_minecraft._tcp." + host);
    if (srv.length) return { host: srv[0].name, port: srv[0].port };
  } catch (e) { /* tidak ada SRV, pakai port default */ }
  return { host, port: 25565 };
}

function ping(host, port, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port });
    let buf = Buffer.alloc(0);
    const done = (err, val) => { sock.destroy(); err ? reject(err) : resolve(val); };
    sock.setTimeout(timeout, () => done(new Error("timeout")));
    sock.on("error", done);
    sock.on("connect", () => {
      const h = Buffer.from(host, "utf8");
      const port16 = Buffer.alloc(2); port16.writeUInt16BE(port);
      const hs = Buffer.concat([varint(0), varint(772), varint(h.length), h, port16, varint(1)]);
      sock.write(Buffer.concat([varint(hs.length), hs, Buffer.from([1, 0])]));
    });
    sock.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const len = readVarint(buf, 0);
      if (!len || buf.length < len.offset + len.value) return;
      const id = readVarint(buf, len.offset);
      const strLen = readVarint(buf, id.offset);
      try {
        done(null, JSON.parse(buf.slice(strLen.offset, strLen.offset + strLen.value).toString("utf8")));
      } catch (e) { done(e); }
    });
  });
}

async function getServer() {
  try {
    const t = await resolveTarget(MC_HOST);
    const s = await ping(t.host, t.port);
    const p = s.players || {};
    return {
      online: true,
      players: p.online || 0,
      max: p.max || 0,
      names: (p.sample || []).map((x) => x.name).filter((n) => n && !/§/.test(n)).slice(0, 20),
      version: (s.version && s.version.name) || null
    };
  } catch (e) {
    return { online: false, players: 0, max: 0, names: [], version: null };
  }
}

async function getDiscord() {
  try {
    const r = await fetch(`https://discord.com/api/v10/invites/${DISCORD_INVITE}?with_counts=true`, {
      headers: { "User-Agent": "RickleCityWebsite (status)" }
    });
    if (!r.ok) throw new Error("discord " + r.status);
    const d = await r.json();
    const g = d.guild || {};
    return {
      ok: true,
      name: g.name || null,
      members: d.approximate_member_count || 0,
      online: d.approximate_presence_count || 0,
      icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=128` : null
    };
  } catch (e) {
    return { ok: false, name: null, members: 0, online: 0, icon: null };
  }
}

module.exports = async (req, res) => {
  const [server, discord] = await Promise.all([getServer(), getDiscord()]);
  res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).send(JSON.stringify({ server, discord, updated: new Date().toISOString() }));
};

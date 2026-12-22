/* Dipakai bersama oleh halaman tiket pemain (/tiket) dan dashboard staf (/panel) */
window.RK = (function () {
  "use strict";
  var STATUS = { terbuka: "Terbuka", diterima: "Diterima", ditolak: "Ditolak", selesai: "Selesai" };
  var CATEGORY = { lapor: "Lapor pemain", banding: "Banding hukuman", bug: "Lapor bug", lainnya: "Bantuan" };

  // h("div.kelas", {attr}, anak...) — teks selalu dipasang sebagai teks, bukan HTML
  function h(sel, props) {
    var p = sel.split("."), e = document.createElement(p[0]);
    if (p.length > 1) e.className = p.slice(1).join(" ");
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else if (k in e && k !== "list") e[k] = v;
      else if (v != null && v !== false) e.setAttribute(k, v);
    });
    Array.prototype.slice.call(arguments, 2).flat().forEach(function (c) { if (c != null && c !== false) e.append(c); });
    return e;
  }

  function api(op, data) {
    return fetch("/api/panel", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ op: op }, data))
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok) return d;
        var e = new Error(d.error || "Server sedang bermasalah. Coba lagi sebentar."); e.status = r.status; throw e;
      });
    }, function () { throw new Error("Koneksi terputus. Periksa internetmu, lalu coba lagi."); });
  }

  function when(ms) {
    var d = new Date(ms), today = new Date().toDateString() === d.toDateString();
    return d.toLocaleString("id-ID", today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function linkify(text) {
    return text.split(/(https?:\/\/[^\s<>"]+)/).map(function (p, i) {
      return i % 2 ? h("a", { href: p, target: "_blank", rel: "noopener noreferrer nofollow" }, p) : p;
    });
  }

  function bubble(m, mine) {
    if (m.from === "system") return h("div.msg-sys", null, m.body + " oleh " + m.name + " · " + when(m.at));
    var me = m.from === mine;
    return h(me ? "div.msg.is-mine" : "div.msg", null,
      h("div.msg__meta", null, h("b", null, m.name), m.from === "staff" ? h("span.msg__tag", null, "Staf") : null, h("time", null, when(m.at))),
      h("p", null, linkify(m.body)));
  }

  /* Kotak chat: memuat pesan baru tiap 4 detik selama tab terlihat.
     opt.load(after) -> Promise{ticket,messages,next}, opt.send(body, after), opt.mine, opt.onTicket(ticket) */
  function chat(opt) {
    var next = 0, busy = false, stopped = false;
    var log = h("div.chat__log", { role: "log", "aria-live": "polite", tabIndex: 0 });
    var input = h("textarea", { rows: 2, maxLength: 1500, placeholder: "Tulis pesan", "aria-label": "Tulis pesan" });
    var send = h("button.btn.btn-primary", { type: "submit" }, "Kirim");
    var err = h("p.form-error", { role: "alert", hidden: true });
    var form = h("form.chat__form", { onsubmit: submit }, input, send);
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(hover: hover)").matches) { e.preventDefault(); form.requestSubmit(); }
    });
    function show(d) {
      if (stopped) return;
      var atEnd = next === 0 || log.scrollHeight - log.scrollTop - log.clientHeight < 80;
      d.messages.forEach(function (m) { log.append(bubble(m, opt.mine)); });
      next = d.next;
      opt.onTicket(d.ticket);
      if (atEnd && d.messages.length) log.scrollTop = log.scrollHeight;
    }
    function fail(e) { if (stopped) return; err.textContent = e.message; err.hidden = false; if (opt.onError) opt.onError(e); }
    function run(p) {
      busy = true;
      return p.then(function (d) { err.hidden = true; show(d); }).finally(function () { busy = false; });
    }
    function poll() { if (!busy && !document.hidden) run(opt.load(next)).catch(fail); }
    function submit(e) {
      e.preventDefault();
      var body = input.value.trim();
      if (!body || busy) return;
      send.disabled = true;
      run(opt.send(body, next)).then(function () { input.value = ""; }, fail).then(function () { send.disabled = false; input.focus(); });
    }
    poll();
    var timer = setInterval(poll, 4000);
    return {
      el: h("div.chat", null, log, err, form), run: function (p) { return run(p).catch(fail); }, next: function () { return next; },
      lock: function (on, note) { form.hidden = on; if (on) { err.textContent = note; err.hidden = false; err.className = "form-note"; } else err.className = "form-error"; },
      stop: function () { stopped = true; clearInterval(timer); }
    };
  }

  function badge(s) { return h("span.badge.badge--" + s, null, STATUS[s] || s); }
  return { h: h, api: api, when: when, chat: chat, badge: badge, STATUS: STATUS, CATEGORY: CATEGORY };
})();

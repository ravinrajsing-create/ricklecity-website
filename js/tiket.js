/* Halaman chat tiket untuk pemain. Link: /tiket#NOMOR.KUNCI (kunci juga disimpan di browser ini) */
(function () {
  "use strict";
  var h = RK.h, app = document.getElementById("app"), current;
  function mine() { try { return JSON.parse(localStorage.getItem("rk_tickets")) || []; } catch (e) { return []; } }
  function save(l) { localStorage.setItem("rk_tickets", JSON.stringify(l.slice(0, 30))); }

  function home(msg) {
    var l = mine();
    app.replaceChildren(h("section.sheet", null,
      h("h1", null, "Tiket saya"),
      msg ? h("p.form-error", { role: "alert" }, msg) : null,
      l.length
        ? h("ul.mylist", null, l.map(function (t) {
            return h("li", null, h("a", { href: "#" + t.id + "." + t.key }, h("b", null, "#" + t.id + " " + t.title), h("small", null, RK.when(t.at))));
          }))
        : h("p.muted", null, "Belum ada tiket di browser ini. Kalau kamu punya link tiket, buka link itu."),
      h("a.btn.btn-primary", { href: "/#tiket" }, "Buat tiket baru")));
  }

  function open(id, key) {
    var state = h("span"), title = h("h1", null, "Tiket #" + id), sub = h("p.muted", null, "Memuat…"), last;
    current = RK.chat({
      mine: "user",
      load: function (after) { return RK.api("ticket.view", { id: id, key: key, after: after }); },
      send: function (body, after) { return RK.api("ticket.say", { id: id, key: key, body: body, after: after }); },
      onTicket: function (t) {
        if (last === t.status) return;
        last = t.status;
        title.textContent = "#" + id + " " + t.title;
        sub.textContent = RK.CATEGORY[t.category] + " · " + t.minecraft;
        state.replaceChildren(RK.badge(t.status));
        current.lock(t.status === "ditolak" || t.status === "selesai", "Tiket ini sudah ditutup. Buat tiket baru kalau masih butuh bantuan.");
        var l = mine().filter(function (x) { return x.id !== id; });
        save([{ id: id, key: key, title: t.title, at: t.created }].concat(l));
      },
      onError: function (e) { if (e.status === 404) { current.stop(); home(e.message); } }
    });
    app.replaceChildren(h("section.sheet.sheet--chat", null,
      h("header.chat__head", null, h("a.back", { href: "#", "aria-label": "Kembali ke daftar tiket" }, "←"), h("div", null, title, sub), state),
      current.el,
      h("p.muted.small", null, "Simpan link halaman ini. Siapa pun yang punya link-nya bisa membaca tiketmu, jadi jangan dibagikan.")));
  }

  function route() {
    if (current) { current.stop(); current = null; }
    var m = location.hash.match(/^#(\d+)\.([0-9a-f]{64})$/);
    if (m) open(Number(m[1]), m[2]); else home();
  }
  addEventListener("hashchange", route);
  route();
})();

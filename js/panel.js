/* Dashboard staf: tiket, edit web, akun, riwayat. Hak akses diperiksa di server (src/lib.rs), bukan di sini. */
(function () {
  "use strict";
  var h = RK.h, api = RK.api, app = document.getElementById("app");
  var me = null, chat = null, listTimer = null, dirty = false, view, rail;

  /* ---------- Bantuan kecil ---------- */
  var toastEl = document.getElementById("toast"), toastT;
  function toast(m) { toastEl.textContent = m; toastEl.classList.add("is-show"); clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove("is-show"); }, 2600); }
  function guard(e) { if (e.status === 401 && me) { me = null; stop(); loginView(e.message); } else toast(e.message); }
  function stop() { if (chat) { chat.stop(); chat = null; } clearInterval(listTimer); }
  function ask(title, text, yes, danger) {
    return new Promise(function (done) {
      var d = h("dialog.dialog", { onclose: function () { d.remove(); done(d.returnValue === "ya"); } },
        h("form", { method: "dialog" }, h("h2", null, title), h("p", null, text),
          h("div.row", null, h("button.btn.btn-ghost", { value: "batal" }, "Batal"), h("button.btn." + (danger ? "btn-danger" : "btn-primary"), { value: "ya" }, yes))));
      document.body.append(d); d.showModal();
    });
  }
  function field(label, input, hint) { return h("label.field", null, h("span", null, label), input, hint ? h("small", null, hint) : null); }
  function submitForm(kids, label, run) {
    var err = h("p.form-error", { role: "alert", hidden: true }), b = h("button.btn.btn-primary", { type: "submit" }, label);
    return h("form.stack", { onsubmit: function (e) {
      e.preventDefault(); err.hidden = true; b.disabled = true;
      run(e.target.elements).catch(function (x) { err.textContent = x.message; err.hidden = false; }).then(function () { b.disabled = false; });
    } }, kids, err, b);
  }

  /* ---------- Masuk & undangan ---------- */
  function gate(title, sub, form) {
    app.className = "gate";
    app.replaceChildren(h("section.sheet.sheet--narrow", null, h("img", { src: "assets/rk.webp", width: 84, height: 84, alt: "" }), h("h1", null, title), h("p.muted", null, sub), form));
  }
  function enter(u) { me = u; if (/^#undang=/.test(location.hash)) history.replaceState(null, "", "#tiket"); shell(); route(); }
  function loginView(msg) {
    gate("Dashboard staf", msg || "Masuk dengan akun admin atau dev.", submitForm([
      field("Nama", h("input", { name: "nama", autocomplete: "username", required: true, maxLength: 16 })),
      field("Password", h("input", { name: "pw", type: "password", autocomplete: "current-password", required: true, maxLength: 200 }))
    ], "Masuk", function (f) { return api("login", { name: f.nama.value, password: f.pw.value }).then(enter); }));
  }
  function newPw() {
    return [field("Password baru", h("input", { name: "pw", type: "password", autocomplete: "new-password", required: true, minLength: 10, maxLength: 200 }), "Minimal 10 karakter. Jangan pakai password dari akun lain."),
      field("Ulangi password", h("input", { name: "pw2", type: "password", autocomplete: "new-password", required: true, maxLength: 200 }))];
  }
  function samePw(f) { return f.pw.value === f.pw2.value ? Promise.resolve() : Promise.reject(new Error("Kedua password tidak sama.")); }
  function inviteView(token) {
    api("invite.info", { token: token }).then(function (i) {
      gate("Halo, " + i.name, "Buat password untuk akun " + (i.role === "dev" ? "dev" : "admin") + "-mu.", submitForm(
        [h("input", { name: "nama", autocomplete: "username", value: i.name, hidden: true })].concat(newPw()), "Simpan dan masuk",
        function (f) { return samePw(f).then(function () { return api("invite.accept", { token: token, password: f.pw.value }); }).then(enter); }));
    }, function (e) { loginView(e.message); });
  }

  /* ---------- Kerangka ---------- */
  var MENU = [["tiket", "Tiket"], ["web", "Edit web"], ["akun", "Akun"], ["riwayat", "Riwayat", 1]];
  function shell() {
    app.className = "shell";
    rail = h("nav.rail", { "aria-label": "Menu dashboard" },
      h("a.rail__brand", { href: "/" }, h("img", { src: "assets/rk.webp", width: 36, height: 36, alt: "" }), h("span", null, "Rickle", h("b", null, "City"))),
      MENU.filter(function (m) { return !m[2] || me.role === "dev"; }).map(function (m) { return h("a", { href: "#" + m[0], "data-k": m[0] }, m[1], m[0] === "tiket" ? h("span.count", { id: "count", hidden: true }) : null); }),
      h("div.rail__me", null, h("b", null, me.name), h("small", null, me.role === "dev" ? "Dev" : "Admin"),
        h("button.link", { type: "button", onclick: function () { leave().then(function (ok) { if (ok) api("logout").then(function () { me = null; stop(); loginView("Kamu sudah keluar."); }, guard); }); } }, "Keluar")));
    view = h("main.view", { id: "view" });
    app.replaceChildren(rail, view);
  }
  function leave() {
    if (!dirty) return Promise.resolve(true);
    return ask("Perubahan belum disimpan", "Kalau pindah sekarang, perubahan di bagian ini hilang.", "Buang perubahan", true).then(function (y) { if (y) dirty = false; return y; });
  }
  var lastHash = location.hash, skip = false;
  function route() {
    if (skip) { skip = false; return; }
    var inv = location.hash.match(/^#undang=([\w]+)$/);
    if (inv) return inviteView(inv[1]);
    if (!me) return;
    leave().then(function (ok) {
      if (!ok) { skip = true; location.hash = lastHash; return; }
      lastHash = location.hash; stop();
      var p = location.hash.slice(1).split("="), k = p[0] || "tiket";
      if (k === "riwayat" && me.role !== "dev") k = "tiket";
      Array.prototype.forEach.call(rail.querySelectorAll("[data-k]"), function (a) { a.classList.toggle("is-current", a.dataset.k === k); });
      ({ tiket: tickets, web: web, akun: accounts, riwayat: history_ }[k] || tickets)(p[1]);
    });
  }
  addEventListener("hashchange", route);
  addEventListener("beforeunload", function (e) { if (dirty) e.preventDefault(); });

  /* ---------- Tiket ---------- */
  var filter = "aktif", query = "", rows = [];
  function waiting(t) { return t.last === "user" && t.status !== "selesai" && t.status !== "ditolak"; }
  function tickets(openId) {
    openId = Number(openId) || 0;
    var list = h("div.tlist__rows"), pane = h("section.tpane");
    var search = h("input", { type: "search", placeholder: "Cari nama, judul, atau nomor", "aria-label": "Cari tiket", value: query, oninput: function (e) { query = e.target.value; draw(); } });
    var tabs = h("div.seg", null, [["aktif", "Aktif"], ["selesai", "Ditutup"], ["semua", "Semua"]].map(function (f) {
      return h("button" + (f[0] === filter ? ".is-on" : ""), { type: "button", onclick: function (e) { filter = f[0]; Array.prototype.forEach.call(tabs.children, function (b) { b.classList.toggle("is-on", b === e.target); }); draw(); } }, f[1]);
    }));
    view.className = "view view--tickets" + (openId ? " has-open" : "");
    view.replaceChildren(h("section.tlist", null, h("header", null, h("h1", null, "Tiket"), search, tabs), list), pane);

    function draw() {
      var q = query.trim().toLowerCase().replace(/^#/, ""), n = rows.filter(waiting).length, c = document.getElementById("count");
      c.textContent = n; c.hidden = !n; document.title = (n ? "(" + n + ") " : "") + "Dashboard Rickle City";
      var show = rows.filter(function (t) {
        var shut = t.status === "selesai" || t.status === "ditolak";
        return (filter === "semua" || (filter === "selesai") === shut) && (!q || String(t.id) === q || (t.minecraft + " " + t.discord + " " + t.title).toLowerCase().indexOf(q) >= 0);
      });
      list.replaceChildren.apply(list, show.length ? show.map(function (t) {
        return h("a.trow" + (t.id === openId ? ".is-open" : "") + (waiting(t) ? ".is-new" : ""), { href: "#tiket=" + t.id },
          h("span.trow__top", null, h("b", null, "#" + t.id + " " + t.title), h("time", null, RK.when(t.updated))),
          h("span.trow__sub", null, t.minecraft + " · " + RK.CATEGORY[t.category], RK.badge(t.status)));
      }) : [h("p.empty", null, rows.length ? "Tidak ada tiket yang cocok." : "Belum ada tiket.")]);
    }
    function load() { if (!document.hidden) api("tickets").then(function (d) { rows = d.tickets; draw(); }).catch(guard); }
    draw(); load(); listTimer = setInterval(load, 10000);

    if (!openId) { pane.append(h("p.empty", null, "Pilih tiket di sebelah kiri untuk membaca dan membalas.")); return; }
    var title = h("h2", null, "Tiket #" + openId), sub = h("p.muted"), acts = h("div.status", { role: "group", "aria-label": "Status tiket" }), last;
    var box = chat = RK.chat({
      mine: "staff",
      load: function (a) { return api("ticket.open", { id: openId, after: a }); },
      send: function (b, a) { return api("ticket.reply", { id: openId, body: b, after: a }).then(function (d) { load(); return d; }); },
      onTicket: function (t) {
        if (last === t.status) return;
        last = t.status;
        title.textContent = "#" + t.id + " " + t.title;
        sub.textContent = RK.CATEGORY[t.category] + " · " + t.minecraft + " · Discord: " + t.discord;
        acts.replaceChildren.apply(acts, Object.keys(RK.STATUS).map(function (s) {
          return h("button.st.st--" + s + (s === t.status ? ".is-on" : ""), { type: "button", "aria-pressed": String(s === t.status), onclick: function () {
            if (s !== last) box.run(api("ticket.status", { id: openId, status: s, after: box.next() })).then(load);
          } }, RK.STATUS[s]);
        }));
      },
      onError: guard
    });
    pane.append(h("header.chat__head", null, h("a.back", { href: "#tiket", "aria-label": "Kembali ke daftar tiket" }, "←"), h("div", null, title, sub),
      me.role === "dev" ? h("button.link.link--danger", { type: "button", onclick: function () {
        ask("Hapus tiket #" + openId + "?", "Semua pesan di tiket ini hilang permanen dan tidak bisa dikembalikan.", "Hapus tiket", true).then(function (y) {
          if (y) api("ticket.delete", { id: openId }).then(function () { toast("Tiket #" + openId + " dihapus"); location.hash = "tiket"; }, guard);
        });
      } }, "Hapus") : null), acts, box.el);
  }

  /* ---------- Edit web ---------- */
  var S = "text", A = "area", L = "lines";
  var RULE = [["code", "Kode", S], ["name", "Nama aturan", S], ["body", "Penjelasan", A, "Pakai **teks** untuk tebal. Baris baru ikut tampil di web."], ["ok", "Contoh yang benar", L], ["bad", "Contoh pelanggaran", L]];
  var FORMS = {
    situs: { label: "Umum & pengumuman", fields: [
      ["notice", "Pengumuman", A, "Tampil di bagian paling atas halaman. Kosongkan untuk menyembunyikan."], ["sub", "Teks di bawah logo", A],
      ["ip", "IP server", S, "Alamat yang disalin pengunjung. Status online tetap dibaca dari server utama."], ["version", "Versi Minecraft", S], ["discord", "Link Discord", S, "Diawali https://discord.gg/"]] },
    jobs: { label: "Pekerjaan", list: [["title", "Nama", S], ["tag", "Kelompok", S], ["text", "Penjelasan", A], ["color", "Warna", { "": "Abu-abu", blue: "Biru", green: "Hijau", red: "Merah" }]], add: "Tambah pekerjaan" },
    zones: { label: "Zona", fixed: ["Green Zone", "Yellow Zone", "Red Zone"], list: [["title", "Judul", S], ["desc", "Penjelasan", A], ["places", "Lokasi", L], ["no", "Dilarang", L], ["yes", "Boleh", L]] },
    rules: { label: "Rules", groups: { rp: "Dasar roleplay", crime: "Kriminal & peperangan", game: "Gameplay", discord: "Discord" }, list: RULE, add: "Tambah aturan" },
    team: { label: "Tim", list: [["name", "Nama", S], ["role", "Jabatan", S]], add: "Tambah anggota" }
  };
  function web(section) {
    if (!FORMS[section]) section = "situs";
    view.className = "view";
    view.replaceChildren(h("p.empty", null, "Memuat isi web…"));
    Promise.all([api("content"), fetch("/").then(function (r) { return r.text(); })]).then(function (r) {
      var base = RKContent.extract(new DOMParser().parseFromString(r[1], "text/html"));
      var data = r[0][section] || base[section];
      if (FORMS[section].groups) data = Object.assign({}, base[section], data);
      editor(section, JSON.parse(JSON.stringify(data)), !!r[0][section]);
    }).catch(guard);
  }
  function editor(section, data, edited) {
    var F = FORMS[section], body = h("div.stack"), state = h("span.muted", null, edited ? "Sudah diedit" : "Masih isi bawaan");
    var save = h("button.btn.btn-primary", { type: "button", disabled: true, onclick: function () {
      save.disabled = true;
      api("content.save", { section: section, value: data }).then(function () { dirty = false; state.textContent = "Tersimpan"; toast("Tersimpan. Tampil di web dalam beberapa detik."); }, function (e) { save.disabled = false; guard(e); });
    } }, "Simpan");
    function touch() { dirty = true; save.disabled = false; state.textContent = "Belum disimpan"; }
    function control(o, f) {
      var v = o[f[0]], i;
      if (typeof f[2] === "object") {
        i = h("select", null, Object.keys(f[2]).map(function (k) { return h("option", { value: k }, f[2][k]); }));
        i.value = v || "";
      } else if (f[2] === S) i = h("input", { value: v || "", maxLength: 200 });
      else i = h("textarea", { rows: f[2] === L ? Math.max(2, (v || []).length) : 3, maxLength: 2000, value: f[2] === L ? (v || []).join("\n") : v || "" });
      i.addEventListener("input", function () {
        o[f[0]] = f[2] === L ? i.value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean) : i.value; touch();
      });
      return field(f[1], i, f[3] || (f[2] === L ? "Satu baris untuk satu poin." : null));
    }
    function list(items, openAt) {
      var box = h("div.items");
      items.forEach(function (o, n) {
        var name = F.fixed ? F.fixed[n] : (o.code ? o.code + " · " : "") + (o.name || o.title || "Tanpa nama");
        function move(d) { items.splice(n + d, 0, items.splice(n, 1)[0]); touch(); box.replaceWith(list(items, n + d)); }
        box.append(h("details.item", { open: n === openAt }, h("summary", null, name),
          h("div.stack", null, F.list.map(function (f) { return control(o, f); }),
            F.fixed ? null : h("div.row", null,
              h("button.link", { type: "button", disabled: n === 0, onclick: function () { move(-1); } }, "Naikkan"),
              h("button.link", { type: "button", disabled: n === items.length - 1, onclick: function () { move(1); } }, "Turunkan"),
              h("button.link.link--danger", { type: "button", onclick: function () { items.splice(n, 1); touch(); box.replaceWith(list(items)); } }, "Hapus")))));
      });
      if (F.add) box.append(h("button.btn.btn-ghost", { type: "button", onclick: function () {
        var o = {}; F.list.forEach(function (f) { o[f[0]] = f[2] === L ? [] : ""; }); items.push(o); touch(); box.replaceWith(list(items, items.length - 1));
      } }, F.add));
      return box;
    }
    if (F.fields) body.append.apply(body, F.fields.map(function (f) { return control(data, f); }));
    else if (F.groups) Object.keys(F.groups).forEach(function (g) { data[g] = data[g] || []; body.append(h("h2", null, F.groups[g]), list(data[g])); });
    else body.append(list(data));

    view.replaceChildren(h("header.head", null, h("h1", null, "Edit web"), h("a.link", { href: "/", target: "_blank", rel: "noopener" }, "Lihat web")),
      h("nav.seg.seg--wrap", { "aria-label": "Bagian web" }, Object.keys(FORMS).map(function (k) { return h("a" + (k === section ? ".is-on" : ""), { href: "#web=" + k }, FORMS[k].label); })),
      body,
      h("footer.savebar", null, state, edited ? h("button.link.link--danger", { type: "button", onclick: function () {
        ask("Kembalikan ke isi bawaan?", "Semua hasil edit di bagian " + F.label + " dihapus dan diganti teks bawaan website.", "Kembalikan", true).then(function (y) {
          if (y) api("content.reset", { section: section }).then(function () { dirty = false; toast("Bagian ini kembali ke bawaan"); web(section); }, guard);
        });
      } }, "Kembalikan ke bawaan") : null, save));
  }

  /* ---------- Akun ---------- */
  function accounts() {
    view.className = "view";
    var pw = submitForm([field("Password lama", h("input", { name: "old", type: "password", autocomplete: "current-password", required: true }))].concat(newPw()), "Ganti password", function (f) {
      return samePw(f).then(function () { return api("password", { old: f.old.value, password: f.pw.value }); }).then(function () { toast("Password diganti. Perangkat lain otomatis keluar."); accounts(); });
    });
    view.replaceChildren(h("header.head", null, h("h1", null, "Akun")));
    if (me.role === "dev") {
      var table = h("div.items"), out = h("div");
      var draw = function () { return api("users").then(function (d) {
        table.replaceChildren.apply(table, d.users.map(function (u) {
          return h("div.urow", null, h("div", null, h("b", null, u.name), h("small", null, (u.role === "dev" ? "Dev" : "Admin") + (u.off ? " · nonaktif" : ""))),
            h("div.row", null, h("button.link", { type: "button", onclick: function () { link(u.name, u.role); } }, "Link password baru"),
              u.name === me.name ? null : h("button.link", { type: "button", onclick: function () { api("user.off", { name: u.name, off: !u.off }).then(draw).catch(guard); } }, u.off ? "Aktifkan" : "Nonaktifkan"),
              u.name === me.name ? null : h("button.link.link--danger", { type: "button", onclick: function () {
                ask("Hapus akun " + u.name + "?", "Akun ini tidak bisa masuk lagi. Balasan tiketnya tetap ada.", "Hapus akun", true).then(function (y) { if (y) api("user.delete", { name: u.name }).then(draw).catch(guard); });
              } }, "Hapus")));
        }));
      }).catch(guard); };
      var link = function (name, role) { return api("user.invite", { name: name, role: role }).then(function (d) {
        var url = location.origin + "/panel#undang=" + d.token, i = h("input", { readOnly: true, value: url, "aria-label": "Link undangan", onfocus: function () { i.select(); } });
        out.replaceChildren(h("div.notice", null, h("b", null, d.reset ? "Link password baru untuk " + d.name : "Undangan untuk " + d.name),
          h("p", null, "Kirim lewat DM ke orangnya saja. Berlaku 48 jam dan hanya sekali pakai."),
          h("div.row", null, i, h("button.btn.btn-primary", { type: "button", onclick: function () { navigator.clipboard.writeText(url).then(function () { toast("Link disalin"); }, function () { i.select(); }); } }, "Salin"))));
      }).catch(function (e) { guard(e); throw e; }); };
      view.append(h("section.card", null, h("h2", null, "Akun staf"), table, out,
        h("h2", null, "Undang staf baru"),
        submitForm([h("div.two", null, field("Nama", h("input", { name: "nama", required: true, minLength: 3, maxLength: 16, pattern: "[A-Za-z0-9_]+" }), "3–16 karakter: huruf, angka, _"),
          field("Hak akses", h("select", { name: "role" }, h("option", { value: "admin" }, "Admin: tiket dan edit web"), h("option", { value: "dev" }, "Dev: semua, termasuk akun"))))], "Buat link undangan",
          function (f) { return link(f.nama.value, f.role.value).then(function () { f.nama.value = ""; }); })));
      draw();
    }
    view.append(h("section.card", null, h("h2", null, "Ganti password saya"), pw));
  }

  /* ---------- Riwayat (dev) ---------- */
  function history_() {
    view.className = "view";
    var box = h("ul.log");
    view.replaceChildren(h("header.head", null, h("h1", null, "Riwayat"), h("button.btn.btn-ghost", { type: "button", onclick: function () {
      api("backup").then(function (d) {
        var a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: "application/json" })), download: "ricklecity-backup-" + new Date().toISOString().slice(0, 10) + ".json" });
        a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      }, guard);
    } }, "Unduh backup")), box);
    api("log").then(function (d) {
      box.replaceChildren.apply(box, d.log.length ? d.log.map(function (r) { return h("li", null, h("time", null, RK.when(r.at)), h("span", null, h("b", null, r.who), " " + r.what)); }) : [h("li", null, "Belum ada riwayat.")]);
    }, guard);
  }

  /* ---------- Mulai ---------- */
  if (/^#undang=/.test(location.hash)) route();
  else api("me").then(enter, function (e) { loginView(e.status === 401 ? null : e.message); });
})();

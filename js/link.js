/* Halaman /link: masukkan kode dari /linkweb, lalu lihat level dan EXP dari waktu bermain */
(function () {
  "use strict";
  var h = RK.h, app = document.getElementById("app"), timer, lastExp = 0;
  var num = function (n) { return Number(n || 0).toLocaleString("id-ID"); };

  function remember(p) {   // dibaca halaman utama untuk menampilkan nama dan level di navbar
    if (p) localStorage.setItem("rk_player", JSON.stringify({ name: p.name, level: p.level })); else localStorage.removeItem("rk_player");
  }
  function time(min) {
    var j = Math.floor(min / 60), m = min % 60;
    return (j ? num(j) + " jam " : "") + (m || !j ? m + " menit" : "");
  }

  function form(note) {
    clearInterval(timer);
    var err = h("p.form-error", { role: "alert", hidden: !note }, note || "");
    var input = h("input.code", { name: "code", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 7, required: true, placeholder: "000000", "aria-label": "Kode 6 digit" });
    var btn = h("button.btn.btn-primary", { type: "submit" }, "Hubungkan akun");
    input.addEventListener("input", function () {
      input.value = input.value.replace(/\D/g, "").slice(0, 6);
      err.hidden = true;
    });
    app.replaceChildren(h("section.sheet.sheet--link", null,
      h("a.back", { href: "/", "aria-label": "Kembali ke halaman utama" }, "←"),
      h("h1", null, "Hubungkan akun Minecraft"),
      h("p.muted", null, "Waktu bermainmu jadi EXP dan level di website. Hadiah pertama kali terhubung: satu sepeda."),
      h("ol.steps", null,
        h("li", null, "Masuk ke server ", h("b", null, "ricklecity.my.id")),
        h("li", null, "Ketik ", h("code", null, "/linkweb"), ", lalu lihat kode yang muncul di layar"),
        h("li", null, "Ketik kodenya di sini. Kode berlaku 5 menit.")),
      h("form.stack", { onsubmit: function (e) {
        e.preventDefault();
        if (input.value.length !== 6) { err.textContent = "Kodenya harus 6 angka."; err.hidden = false; input.focus(); return; }
        btn.disabled = true;
        RK.api("link.use", { code: input.value }).then(function (p) { show(p); }, function (x) {
          err.textContent = x.message; err.hidden = false; btn.disabled = false; input.select();
        });
      } }, input, err, btn)));
    input.focus();
  }

  function show(p) {
    remember(p);
    var bar = h("span.xp__fill"), part = (p.exp - p.from) / (p.to - p.from);
    bar.style.transform = "scaleX(" + (lastExp ? part : 0) + ")";
    app.replaceChildren(h("section.sheet.sheet--link", null,
      h("a.back", { href: "/", "aria-label": "Kembali ke halaman utama" }, "←"),
      h("div.who", null,
        h("img", { src: "https://mc-heads.net/avatar/" + encodeURIComponent(p.name) + "/72", width: 72, height: 72, alt: "" }),
        h("div", null, h("h1", null, p.name), h("p.muted", null, "Bermain " + time(p.minutes)))),
      h("div.xp", null,
        h("div.xp__top", null, h("b", null, "Level " + p.level), h("span", null, num(p.exp) + " / " + num(p.to) + " EXP")),
        h("div.xp__bar", { role: "progressbar", "aria-valuemin": p.from, "aria-valuemax": p.to, "aria-valuenow": p.exp, "aria-label": "EXP menuju level berikutnya" }, bar),
        h("p.muted.small", null, num(p.to - p.exp) + " EXP lagi ke level " + (p.level + 1) + ". 1 menit bermain = 1 EXP.")),
      h("p.gift", null, p.bike ? "Sepeda hadiahmu sudah dikirim di server." : "Sepeda hadiahmu dikirim saat kamu online di server. Tunggu sekitar 1 menit."),
      h("button.link", { type: "button", onclick: function () { RK.api("link.logout").then(function () { remember(null); lastExp = 0; form(); }, function (e) { form(e.message); }); } }, "Keluar dari browser ini")));
    requestAnimationFrame(function () { requestAnimationFrame(function () { bar.style.transform = "scaleX(" + part + ")"; }); });
    lastExp = p.exp;
    clearInterval(timer);
    timer = setInterval(function () {
      if (!document.hidden) RK.api("link.me").then(function (n) { if (n.exp !== p.exp || n.bike !== p.bike) show(n); }, function (e) { if (e.status === 401) { remember(null); form("Akunmu sudah tidak terhubung. Minta kode baru di server."); } });
    }, 30000);
  }

  RK.api("link.me").then(show, function (e) { if (e.status === 401) remember(null); form(e.status === 401 ? null : e.message); });
})();

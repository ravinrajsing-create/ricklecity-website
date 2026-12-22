/*
 * Isi web yang bisa diedit dari dashboard (/panel).
 * index.html tetap berisi teks bawaan; hasil edit diambil dari /api/panel lalu menggantikannya.
 * extract() membaca teks bawaan, dipakai dashboard sebagai isi awal formulir.
 */
(function () {
  "use strict";
  var KEY = "rk_content", ZONES = ["green", "yellow", "red"];
  var SITE = window.SITE = window.SITE || {};
  var all = function (s, r) { return Array.prototype.slice.call(r.querySelectorAll(s)); };
  var txt = function (s, r) { var e = r.querySelector(s); return e ? e.textContent.trim() : ""; };
  var list = function (s, r) { return all(s, r).map(function (e) { return e.textContent.trim(); }); };
  var arr = function (x) { return Array.isArray(x) ? x : []; };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // **tebal** dan `kode`; selain itu teks biasa, jadi HTML dari dashboard tidak pernah dijalankan
  function rich(e, text) {
    String(text || "").split(/(\*\*[^*]+\*\*|`[^`]+`)/).forEach(function (p) {
      if (/^\*\*.+\*\*$/.test(p)) e.appendChild(el("b", "", p.slice(2, -2)));
      else if (/^`.+`$/.test(p)) e.appendChild(el("code", "", p.slice(1, -1)));
      else if (p) e.appendChild(document.createTextNode(p));
    });
    return e;
  }
  function plain(e) {
    if (!e) return "";
    return Array.prototype.map.call(e.childNodes, function (n) {
      return n.nodeName === "B" ? "**" + n.textContent + "**" : n.nodeName === "CODE" ? "`" + n.textContent + "`" : n.textContent;
    }).join("").trim();
  }

  function extract(doc) {
    var rules = {};
    all(".rule-panel", doc).forEach(function (p) {
      rules[p.dataset.panel] = all(".rule", p).map(function (r) {
        return { code: txt(".rule__code", r), name: txt(".rule__name", r), body: plain(r.querySelector(".rule__body p")),
          ok: list(".ex .ok", r), bad: list(".ex .bad", r) };
      });
    });
    return {
      situs: { notice: "", ip: SITE.ip, version: SITE.version, discord: SITE.discord, sub: txt(".hero__sub", doc) },
      jobs: all(".job", doc).map(function (j) {
        return { tag: txt(".job__tag", j), title: txt("h3", j), text: txt("p", j), color: (j.className.match(/job--(\w+)/) || [])[1] || "" };
      }),
      zones: all(".zone", doc).map(function (z) {
        return { title: txt("h3", z), desc: txt(".zone__desc", z), places: list(".zone__places li", z),
          no: list(".zone__rules .no", z), yes: list(".zone__rules .yes", z) };
      }),
      rules: rules,
      team: all(".member", doc).map(function (m) { return { name: txt("b", m), role: txt("small", m) }; })
    };
  }

  function fill(parent, nodes, keep) {
    all(":scope > *", parent).forEach(function (n) { if (!keep || !n.matches(keep)) n.remove(); });
    nodes.forEach(function (n) { parent.appendChild(n); });
  }
  function items(cls, ulCls, rows) {
    var ul = el("ul", ulCls);
    rows.forEach(function (r) { ul.appendChild(el("li", r[0] || cls, r[1])); });
    return ul;
  }
  var tagged = function (c, xs) { return arr(xs).map(function (x) { return [c, x]; }); };

  var paint = {
    situs: function (s) {
      ["ip", "version", "discord"].forEach(function (k) { if (s[k]) SITE[k] = s[k]; });
      all("[data-ip]", document).forEach(function (e) { e.textContent = SITE.ip; });
      all("[data-version]", document).forEach(function (e) { e.textContent = SITE.version; });
      all("[data-discord]", document).forEach(function (e) { e.href = SITE.discord; });
      if (s.sub) document.querySelector(".hero__sub").textContent = s.sub;
      var n = document.getElementById("notice");
      n.textContent = s.notice || ""; n.hidden = !s.notice;
    },
    jobs: function (v) {
      fill(document.querySelector(".jobs"), arr(v).map(function (j) {
        var a = el("article", "job" + (/^(blue|green|red)$/.test(j.color) ? " job--" + j.color : ""));
        a.append(el("span", "job__tag", j.tag), el("h3", "", j.title), el("p", "", j.text));
        return a;
      }));
    },
    zones: function (v) {
      arr(v).slice(0, 3).forEach(function (z, i) {
        var a = document.querySelector(".zone--" + ZONES[i]);
        a.querySelector("h3").textContent = z.title;
        a.querySelector(".zone__desc").textContent = z.desc;
        a.querySelector(".zone__places").replaceWith(items("", "zone__places", tagged("", z.places)));
        a.querySelector(".zone__rules").replaceWith(items("", "zone__rules", tagged("no", z.no).concat(tagged("yes", z.yes))));
      });
    },
    rules: function (v) {
      Object.keys(v).forEach(function (k) {
        var p = all(".rule-panel", document).filter(function (x) { return x.dataset.panel === k; })[0];
        if (p) fill(p, arr(v[k]).map(function (r) {
          var d = el("details", "rule"), s = el("summary"), b = el("div", "rule__body");
          s.append(el("span", "rule__code", r.code), el("span", "rule__name", r.name));
          b.appendChild(rich(el("p"), r.body));
          var ex = tagged("ok", r.ok).concat(tagged("bad", r.bad));
          if (ex.length) b.appendChild(items("", "ex", ex));
          d.append(s, b);
          return d;
        }), ".panel-title");
      });
    },
    team: function (v) {
      fill(document.querySelector(".team"), arr(v).map(function (m) {
        var a = el("div", "member"), d = el("div");
        d.append(el("b", "", m.name), el("small", "", m.role));
        a.append(el("span", "avatar", (m.name || "?").charAt(0).toUpperCase()), d);
        return a;
      }));
    }
  };
  function apply(data) {
    Object.keys(paint).forEach(function (k) {
      if (data && data[k]) try { paint[k](data[k]); } catch (e) { console.warn("isi web:", k, e); }
    });
  }

  window.RKContent = { extract: extract };
  if (!document.getElementById("notice")) return;   // hanya halaman utama yang diganti isinya

  var old = null;
  try { old = localStorage.getItem(KEY); apply(JSON.parse(old)); } catch (e) { /* belum ada simpanan */ }
  fetch("/api/panel").then(function (r) { if (!r.ok) throw r.status; return r.text(); }).then(function (t) {
    if (t === old || (!old && t === "{}")) return;
    var now = JSON.parse(t), before = JSON.parse(old || "{}");
    localStorage.setItem(KEY, t);
    // ada bagian yang dikembalikan ke bawaan: muat ulang sekali supaya teks aslinya muncul lagi
    if (Object.keys(before).some(function (k) { return !now[k]; })) location.reload(); else apply(now);
  }).catch(function () { /* pakai isi bawaan */ });
})();

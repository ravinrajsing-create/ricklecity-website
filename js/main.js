/* Rickle City — interaksi halaman. Pengaturan ada di js/config.js */
(function () {
  "use strict";
  var SITE = window.SITE || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- Isi data dari config ---------- */
  if (SITE.ip) $$("[data-ip]").forEach(function (el) { el.textContent = SITE.ip; });
  if (SITE.version) $$("[data-version]").forEach(function (el) { el.textContent = SITE.version; });
  if (SITE.discord) $$("[data-discord]").forEach(function (el) { el.href = SITE.discord; });
  $("#year").textContent = new Date().getFullYear();

  /* ---------- Toast ---------- */
  var toast = $("#toast"), toastTimer;
  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove("is-show"); }, 2200);
  }

  /* ---------- Salin IP ---------- */
  var copyBtn = $("#copyIp");
  copyBtn.addEventListener("click", function () {
    var ip = SITE.ip || $(".ip-box__value").textContent.trim();
    var done = function () {
      copyBtn.classList.add("is-copied");
      copyBtn.querySelector("use").setAttribute("href", "#i-check");
      copyBtn.querySelector("span").textContent = "Tersalin!";
      showToast("IP " + ip + " disalin");
      setTimeout(function () {
        copyBtn.classList.remove("is-copied");
        copyBtn.querySelector("use").setAttribute("href", "#i-copy");
        copyBtn.querySelector("span").textContent = "Salin IP";
      }, 2000);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(ip).then(done, fallback);
    } else fallback();
    function fallback() {
      var t = document.createElement("textarea");
      t.value = ip; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select();
      try { document.execCommand("copy"); done(); } catch (e) { showToast("Salin manual: " + ip); }
      document.body.removeChild(t);
    }
  });

  /* ---------- Sidebar slide-in ---------- */
  var sidebar = $("#sidebar"), overlay = $("#overlay"), openBtn = $("#sidebarOpen"), closeBtn = $("#sidebarClose");
  var navLinks = $$(".sidebar__nav a");
  navLinks.forEach(function (a, i) { a.style.transitionDelay = ""; a.dataset.delay = (80 + i * 35) + "ms"; });

  function openSidebar() {
    overlay.hidden = false;
    sidebar.style.visibility = "visible";
    requestAnimationFrame(function () {
      overlay.classList.add("is-open");
      sidebar.classList.add("is-open");
      navLinks.forEach(function (a) { a.style.transitionDelay = "0s,0s,0s," + a.dataset.delay + "," + a.dataset.delay; });
    });
    sidebar.setAttribute("aria-hidden", "false");
    openBtn.setAttribute("aria-expanded", "true");
    document.body.classList.add("no-scroll");
    setTimeout(function () { closeBtn.focus(); }, 50);
  }
  function closeSidebar() {
    overlay.classList.remove("is-open");
    sidebar.classList.remove("is-open");
    navLinks.forEach(function (a) { a.style.transitionDelay = ""; });
    sidebar.setAttribute("aria-hidden", "true");
    openBtn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("no-scroll");
    setTimeout(function () {
      if (!sidebar.classList.contains("is-open")) { overlay.hidden = true; sidebar.style.visibility = ""; }
    }, 620);
  }
  openBtn.addEventListener("click", openSidebar);
  closeBtn.addEventListener("click", closeSidebar);
  overlay.addEventListener("click", closeSidebar);
  $$("a", sidebar).forEach(function (a) { a.addEventListener("click", closeSidebar); });

  /* ---------- Navbar: makin discroll makin kecil, klik = melebar lagi ---------- */
  // Lebar mengejar targetnya pelan-pelan (seperti pegas teredam), jadi scroll cepat pun tetap halus.
  var topbar = $("#topbar"), topInner = $(".topbar__inner");
  var SHRINK_DIST = 620;      // jarak scroll (px) sampai navbar paling kecil
  var SPEED = 3.4;            // makin kecil makin lambat
  var expanded = false, expandedAt = 0, pos = 0, goal = 0, barRaf = 0, barLast = 0;
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function drawBar() {
    topbar.style.setProperty("--p", pos.toFixed(4));
    topbar.classList.toggle("is-compact", pos > 0.6);
  }
  function stepBar(now) {
    var dt = Math.min(0.05, (now - barLast) / 1000); barLast = now;
    pos += (goal - pos) * (1 - Math.exp(-dt * SPEED));
    if (Math.abs(goal - pos) < 0.0015) { pos = goal; barRaf = 0; } else barRaf = requestAnimationFrame(stepBar);
    drawBar();
  }
  function aim(p) {
    goal = p;
    if (calm) { pos = p; drawBar(); }
    else if (!barRaf && goal !== pos) { barLast = performance.now(); barRaf = requestAnimationFrame(stepBar); }
  }
  function bounce() {
    topbar.classList.remove("is-bounce"); void topbar.offsetWidth; topbar.classList.add("is-bounce");
  }
  function onScroll() {
    var y = window.scrollY, k = Math.min(1, y / SHRINK_DIST);
    topbar.classList.toggle("is-solid", y > 20);
    if (expanded && Math.abs(y - expandedAt) > 160) expanded = false;   // discroll lagi -> mengecil lagi
    aim(expanded ? 0 : k * k * (3 - 2 * k));
  }
  topInner.addEventListener("click", function (e) {
    if (!topbar.classList.contains("is-compact")) return;
    if (e.target.closest("#sidebarOpen")) return;   // tombol menu tetap membuka sidebar
    e.preventDefault();
    expanded = true; expandedAt = window.scrollY;
    bounce(); aim(0);
  });
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- Akun Minecraft yang sudah terhubung (lihat js/link.js) ---------- */
  try {
    var player = JSON.parse(localStorage.getItem("rk_player"));
    if (player) {
      $$("[data-account]").forEach(function (a) { a.textContent = a.closest(".linkband") ? "Lihat levelku" : player.name + " · Lv " + player.level; });
      $("#ticketForm").elements.minecraft.value = player.name;
    }
  } catch (e) { /* belum terhubung */ }

  /* ---------- Tandai menu aktif sesuai bagian yang terlihat ---------- */
  var allNav = $$(".topnav a, .sidebar__nav a");
  if ("IntersectionObserver" in window) {
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        allNav.forEach(function (a) {
          a.classList.toggle("is-current", a.getAttribute("href") === "#" + e.target.id && !a.dataset.tabLink);
        });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    $$("main section[id]").forEach(function (s) { spy.observe(s); });

    /* animasi muncul saat discroll */
    var revealEls = $$(".section__head, .job, .steps li, .zone, .sanctions, .shot, .member, .cta__inner");
    revealEls.forEach(function (el) { el.classList.add("reveal"); });
    var rev = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("is-visible"); rev.unobserve(e.target); }
      });
    }, { threshold: .08, rootMargin: "0px 0px -6% 0px" });
    revealEls.forEach(function (el) { rev.observe(el); });
  }

  /* ---------- Tab rules ---------- */
  var tabs = $$(".tab"), panels = $$(".rule-panel");
  function setTab(name) {
    tabs.forEach(function (t) {
      var on = t.dataset.tab === name;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    panels.forEach(function (p) { p.classList.toggle("is-active", p.dataset.panel === name); });
  }
  tabs.forEach(function (t) { t.addEventListener("click", function () { setTab(t.dataset.tab); }); });
  $$("[data-tab-link]").forEach(function (a) {
    a.addEventListener("click", function () { setTab(a.dataset.tabLink); clearSearch(); });
  });

  /* ---------- Cari aturan ---------- */
  var search = $("#ruleSearch"), rulesWrap = $("#rules"), emptyMsg = $("#searchEmpty");
  function clearSearch() { if (search.value) { search.value = ""; filterRules(); } }
  function filterRules() {
    var q = search.value.trim().toLowerCase();
    rulesWrap.classList.toggle("is-searching", q.length > 0);
    var total = 0;
    panels.forEach(function (p) {
      var shown = 0;
      $$(".rule", p).forEach(function (r) {
        var hit = !q || r.textContent.toLowerCase().indexOf(q) !== -1;
        r.hidden = !hit;
        if (hit) shown++;
      });
      p.classList.toggle("is-empty", shown === 0);
      total += shown;
    });
    emptyMsg.hidden = !(q && total === 0);
  }
  search.addEventListener("input", filterRules);

  /* ---------- Lightbox galeri ---------- */
  var lb = $("#lightbox"), lbImg = $("#lbImg"), lbCap = $("#lbCap");
  var shots = $$(".shot button"), idx = 0, lastFocus;
  function show(i) {
    idx = (i + shots.length) % shots.length;
    var b = shots[idx], img = b.querySelector("img");
    lbImg.src = b.dataset.full;
    lbImg.alt = img.alt;
    lbCap.textContent = b.parentNode.querySelector("figcaption").textContent;
  }
  function openLb(i) {
    lastFocus = document.activeElement;
    show(i); lb.hidden = false; document.body.classList.add("no-scroll");
    $("#lbClose").focus();
  }
  function closeLb() {
    lb.hidden = true; document.body.classList.remove("no-scroll");
    if (lastFocus) lastFocus.focus();
  }
  shots.forEach(function (b, i) { b.addEventListener("click", function () { openLb(i); }); });
  $("#lbClose").addEventListener("click", closeLb);
  $("#lbPrev").addEventListener("click", function () { show(idx - 1); });
  $("#lbNext").addEventListener("click", function () { show(idx + 1); });
  lb.addEventListener("click", function (e) { if (e.target === lb) closeLb(); });

  /* ---------- Keyboard ---------- */
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (!lb.hidden) closeLb();
      else if (sidebar.classList.contains("is-open")) { closeSidebar(); openBtn.focus(); }
    }
    if (!lb.hidden && e.key === "ArrowLeft") show(idx - 1);
    if (!lb.hidden && e.key === "ArrowRight") show(idx + 1);
  });

  /* ---------- Efek percikan saat klik di mana saja ---------- */
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var cv = document.createElement("canvas"), ctx = cv.getContext("2d");
    cv.className = "spark-canvas";
    cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv);
    var sparks = [], running = false, dpr = 1;
    var COLORS = ["#60a5fa", "#93c5fd", "#3b82f6", "#ffffff", "#818cf8"];
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);
    function burst(x, y) {
      var n = 14;
      for (var i = 0; i < n; i++) {
        var a = (Math.PI * 2 * i) / n + Math.random() * .4;
        var sp = 2.5 + Math.random() * 3.5;
        sparks.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1,
          len: 6 + Math.random() * 8, c: COLORS[(Math.random() * COLORS.length) | 0] });
      }
      sparks.push({ x: x, y: y, ring: true, r: 2, life: 1 });
      if (!running) { running = true; requestAnimationFrame(tick); }
    }
    function tick() {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (var i = sparks.length - 1; i >= 0; i--) {
        var s = sparks[i];
        s.life -= .035;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }
        ctx.globalAlpha = s.life;
        if (s.ring) {
          s.r += 2.2;
          ctx.strokeStyle = "#60a5fa"; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.stroke();
          continue;
        }
        s.x += s.vx; s.y += s.vy; s.vx *= .92; s.vy = s.vy * .92 + .12;
        var m = Math.hypot(s.vx, s.vy) || 1;
        ctx.strokeStyle = s.c; ctx.lineWidth = 2; ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - (s.vx / m) * s.len * s.life, s.y - (s.vy / m) * s.len * s.life);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (sparks.length) requestAnimationFrame(tick);
      else { running = false; ctx.clearRect(0, 0, innerWidth, innerHeight); }
    }
    document.addEventListener("pointerdown", function (e) { burst(e.clientX, e.clientY); }, { passive: true });
  }

  /* ---------- Tiket bantuan (disimpan lewat /api/panel, chat-nya di /tiket) ---------- */
  var tForm = $("#ticketForm");
  if (tForm) {
    var tMsg = $("#ticketMsg"), tBtn = $("#ticketSubmit"), tDone = $("#ticketDone");
    var tInfo = $(".ticket__info"), shownAt = Date.now();
    var detail = tForm.elements.detail;
    detail.addEventListener("input", function () { $("#detailCount").textContent = detail.value.length + "/1500"; });

    var showErr = function (html) { tMsg.innerHTML = html; tMsg.hidden = false; };
    var discordLink = '<a href="' + (SITE.discord || "#") + '" target="_blank" rel="noopener">Discord</a>';

    tForm.addEventListener("submit", function (e) {
      e.preventDefault();
      tMsg.hidden = true;
      var bad = null;
      ["minecraft", "discord", "title", "detail", "proof"].forEach(function (n) {
        var el = tForm.elements[n], ok = el.checkValidity();
        el.classList.toggle("is-invalid", !ok);
        if (!ok && !bad) bad = el;
      });
      if (bad) { bad.focus(); showErr("Periksa lagi kolom yang ditandai merah."); return; }
      if (!tForm.elements.agree.checked) { showErr("Centang pernyataan bahwa kamu sudah membaca rules."); return; }

      var f = tForm.elements;
      var payload = {
        op: "ticket.new", category: f.category.value, minecraft: f.minecraft.value.trim(), discord: f.discord.value.trim(),
        title: f.title.value.trim(), detail: f.detail.value.trim(), proof: f.proof.value.trim(),
        website: f.website.value, elapsed: Date.now() - shownAt
      };
      tBtn.disabled = true; tBtn.textContent = "Mengirim…";
      fetch("/api/panel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }).then(function (d) { d.status = r.status; return d; }); })
        .then(function (d) {
          if (d.id && d.key) {
            var saved = [];
            try { saved = JSON.parse(localStorage.getItem("rk_tickets")) || []; } catch (e) { /* kosong */ }
            saved.unshift({ id: d.id, key: d.key, title: payload.title, at: Date.now() });
            localStorage.setItem("rk_tickets", JSON.stringify(saved.slice(0, 30)));
            $("#ticketId").textContent = "#" + d.id;
            $("#ticketOpen").href = "/tiket#" + d.id + "." + d.key;
            tForm.hidden = true; tInfo.hidden = true; tDone.hidden = false;
            tDone.scrollIntoView({ behavior: "smooth", block: "center" });
          } else if (d.status >= 500 || d.status === 404) {
            showErr((d.error || "Tiket online belum aktif.") + " Buka " + discordLink + " untuk membuat tiket.");
          } else showErr(d.error || "Tiket gagal terkirim. Coba lagi.");
        })
        .catch(function () { showErr("Koneksi bermasalah. Coba lagi, atau buat tiket lewat " + discordLink + "."); })
        .then(function () { tBtn.disabled = false; tBtn.textContent = "Kirim Tiket"; });
    });
    tForm.addEventListener("input", function (e) { if (e.target.classList) e.target.classList.remove("is-invalid"); });
    $("#ticketAgain").addEventListener("click", function () {
      tForm.reset(); $("#detailCount").textContent = "0/1500"; shownAt = Date.now();
      tDone.hidden = true; tForm.hidden = false; tInfo.hidden = false;
    });
  }

  /* ---------- Status server (opsional) ---------- */
  /* Data diambil dari /api/status (fungsi Vercel di folder api/) yang langsung
     ping server Minecraft utama dan membaca jumlah member Discord.
     Kalau /api belum tersedia (mis. dibuka lokal), pakai cadangan publik. */
  var statsSection = $("#statistik");
  if (!SITE.showStatus || !window.fetch) {
    if (statsSection) statsSection.hidden = true;
  } else {
    var fmt = function (n) { return Number(n || 0).toLocaleString("id-ID"); };
    var setText = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
    var inviteCode = function () { return (SITE.discord || "").split("/").pop(); };

    /* Animasi angka naik (count-up) dari angka sebelumnya (awal = 0) ke angka baru */
    var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var gen = 0;   // naik tiap data baru, supaya animasi lama berhenti
    var tween = function (from, to, ms, step) {
      var mine = gen;
      if (reduceMotion || from === to) { step(to); return; }
      var t0 = performance.now();
      var frame = function (now) {
        if (mine !== gen) return;
        var k = Math.min(1, (now - t0) / ms);
        var e = k === 1 ? 1 : 1 - Math.pow(2, -10 * k); // easeOutExpo: cepat lalu melambat
        step(Math.round(from + (to - from) * e));
        if (k < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    };
    var countTo = function (id, to, suffix) {
      var el = document.getElementById(id);
      if (!el) return;
      var from = Number(el.dataset.val || 0);
      el.dataset.val = to;
      if (from !== to || !el.dataset.done) {
        el.classList.remove("is-counting"); void el.offsetWidth; el.classList.add("is-counting");
      }
      el.dataset.done = "1";
      tween(from, to, 1600, function (v) { el.textContent = fmt(v) + (suffix || ""); });
    };
    var pillVal = { p: 0, m: 0 };
    var countPill = function (p, m, ver) {
      var fp = pillVal.p, fm = pillVal.m;
      pillVal = { p: p, m: m };
      tween(0, 1000, 1600, function (k) {
        var e = k / 1000;
        setText("statusText", "Online · " + fmt(Math.round(fp + (p - fp) * e)) + "/" +
          fmt(Math.round(fm + (m - fm) * e)) + " pemain · Java " + ver);
      });
    };

    /* Tunggu sampai bagian statistik terlihat di layar sebelum animasi pertama */
    var whenVisible = new Promise(function (resolve) {
      if (!("IntersectionObserver" in window)) return resolve();
      var io = new IntersectionObserver(function (en) {
        if (en.some(function (x) { return x.isIntersecting; })) { io.disconnect(); resolve(); }
      }, { threshold: 0 });
      io.observe(statsSection);
    });

    var fromFallback = function () {
      return Promise.all([
        fetch("https://api.mcsrvstat.us/3/" + encodeURIComponent(SITE.ip)).then(function (r) { return r.json(); }).catch(function () { return {}; }),
        fetch("https://discord.com/api/v10/invites/" + inviteCode() + "?with_counts=true").then(function (r) { return r.json(); }).catch(function () { return {}; })
      ]).then(function (a) {
        var m = a[0] || {}, d = a[1] || {}, p = m.players || {};
        return {
          server: { online: !!m.online, players: p.online || 0, max: p.max || 0,
            names: (p.list || []).map(function (x) { return x.name; }), version: m.version || null },
          discord: { ok: !!d.guild, name: d.guild && d.guild.name, members: d.approximate_member_count || 0,
            online: d.approximate_presence_count || 0 }
        };
      });
    };

    var render = function (data) {
      gen++;
      var s = data.server || {}, d = data.discord || {}, ver = SITE.version || "";
      var dot = $("#statusDot"), mcDot = $("#mcDot");
      [dot, mcDot].forEach(function (el) { el.classList.remove("is-online", "is-offline", "is-maint", "dot--green", "dot--red", "dot--yellow"); });
      // saat maintenance, proxy mengirim teks "Maintenance" sebagai versi server
      var maint = s.online && /maintenance/i.test(s.version || "");
      if (s.online && !maint) {
        dot.classList.add("is-online"); mcDot.classList.add("dot--green");
        countPill(s.players, s.max, ver);
        if (/Offline|Tutup/.test($("#mcPlayers").textContent)) $("#mcPlayers").dataset.val = 0;
        countTo("mcPlayers", s.players);
        setText("mcSub", "pemain sedang bermain");
        countTo("mcMax", s.max, " slot");
        $("#mcBar").style.width = (s.max ? Math.min(100, (s.players / s.max) * 100) : 0) + "%";
      } else {
        dot.classList.add(maint ? "is-maint" : "is-offline"); mcDot.classList.add(maint ? "dot--yellow" : "dot--red");
        setText("statusText", (maint ? "Sedang maintenance" : "Server offline") + " · Java " + ver);
        pillVal = { p: 0, m: 0 };
        setText("mcPlayers", maint ? "Tutup" : "Offline");
        setText("mcSub", maint ? "sedang maintenance" : "server sedang tidak aktif");
        setText("mcMax", "–"); $("#mcMax").dataset.val = 0;
        $("#mcBar").style.width = "0%";
      }
      var names = $("#mcNames");
      if (s.online && !maint && s.names && s.names.length) {
        names.innerHTML = "";
        var lbl = document.createElement("span"); lbl.className = "stats__names-label"; lbl.textContent = "Sedang online:";
        names.appendChild(lbl);
        s.names.forEach(function (n) {
          var chip = document.createElement("span"); chip.className = "chip";
          var img = document.createElement("img");
          img.src = "https://mc-heads.net/avatar/" + encodeURIComponent(n) + "/24"; img.alt = ""; img.width = 20; img.height = 20; img.loading = "lazy";
          chip.appendChild(img); chip.appendChild(document.createTextNode(n));
          names.appendChild(chip);
        });
        names.hidden = false;
      } else names.hidden = true;

      if (d.ok) {
        countTo("dcMembers", d.members);
        setText("dcName", d.name ? "di server " + d.name : "member");
        countTo("dcOnline", d.online);
      } else {
        setText("dcMembers", "–"); setText("dcName", "data belum tersedia"); setText("dcOnline", "–");
        $("#dcMembers").dataset.val = 0; $("#dcOnline").dataset.val = 0;
      }
      var now = new Date();
      setText("statsUpdated", "Diperbarui otomatis · terakhir " + now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }));
    };

    var load = function () {
      fetch("/api/status?invite=" + encodeURIComponent(inviteCode()), { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .catch(fromFallback)
        .then(function (data) {
          // Kalau server gagal membaca Discord, ambil langsung dari browser
          if (data.discord && data.discord.ok) return data;
          return fetch("https://discord.com/api/v10/invites/" + inviteCode() + "?with_counts=true")
            .then(function (r) { return r.json(); })
            .then(function (d) {
              if (d && d.guild) data.discord = { ok: true, name: d.guild.name,
                members: d.approximate_member_count || 0, online: d.approximate_presence_count || 0 };
              return data;
            })
            .catch(function () { return data; });
        })
        .then(function (data) { return whenVisible.then(function () { render(data); }); })
        .catch(function () { /* biarkan tampilan terakhir */ });
    };
    load();
    var every = Math.max(30, SITE.refreshSeconds || 60) * 1000;
    setInterval(function () { if (!document.hidden) load(); }, every);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });
  }
})();

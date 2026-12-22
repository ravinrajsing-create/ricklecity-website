/*
 * Rickle City — layar pembuka + karakter Minecraft di hero.
 * Kota sudah berupa gambar jadi (assets/img/kota-*.webp). Karakternya kubus CSS 3D dari assets/skin.png,
 * tanpa library dan tanpa loop animasi, jadi ringan di HP.
 * Ganti skin: timpa assets/skin.png (64x64). Skin model lebar (Steve): SLIM = false.
 */
(function () {
  "use strict";
  var SLIM = true;

  /* ---------- Layar pembuka: hilang saat gambar kota siap (paling lama 2,5 detik) ---------- */
  var splash = document.getElementById("splash"), city = document.querySelector(".scene img");
  var opened = false;
  function open() {
    if (opened || !splash) return;
    opened = true;
    setTimeout(function () {
      splash.classList.add("is-done");
      setTimeout(function () { splash.remove(); }, 600);
    }, Math.max(0, 1100 - performance.now()));
  }
  if (city && city.decode) city.decode().then(open, open); else open();
  setTimeout(open, 2500);

  /* ---------- Karakter ---------- */
  var mc = document.getElementById("mc");
  if (!mc) return;
  var skin = new Image();
  skin.onload = build;
  skin.src = "assets/skin.png";

  function build() {
    // skin dengan beberapa tingkat gelap, supaya tiap sisi kubus punya pencahayaan sendiri
    function shaded(dark) {
      var c = document.createElement("canvas"); c.width = c.height = 64;
      var g = c.getContext("2d");
      g.drawImage(skin, 0, 0);
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = "rgba(6,10,30," + dark + ")"; g.fillRect(0, 0, 64, 64);
      return { url: "url(" + c.toDataURL() + ")", g: g };
    }
    var front = shaded(.08), left = shaded(.5), right = shaded(.28), under = shaded(.6);

    function face(box, tex, x, y, w, h, transform) {
      var px = tex.g.getImageData(x, y, w, h).data, seen = false;
      for (var i = 3; i < px.length; i += 4) if (px[i] > 127) { seen = true; break; }
      if (!seen) return;                       // sisi yang kosong tidak perlu dibuat
      var f = document.createElement("i");
      f.style.cssText = "width:" + w + "em;height:" + h + "em;margin:" + -h / 2 + "em 0 0 " + -w / 2 + "em;" +
        "background-image:" + tex.url + ";background-position:" + -x + "em " + -y + "em;transform:" + transform;
      box.appendChild(f);
    }
    function cube(parent, u, v, w, h, d, cy, grow) {
      var b = document.createElement("b");
      b.style.transform = "translateY(" + cy + "em) scale3d(" + (w + grow) / w + "," + (h + grow) / h + "," + (d + grow) / d + ")";
      face(b, front, u + d, v + d, w, h, "translateZ(" + d / 2 + "em)");
      face(b, right, u, v + d, d, h, "rotateY(-90deg) translateZ(" + w / 2 + "em)");
      face(b, left, u + d + w, v + d, d, h, "rotateY(90deg) translateZ(" + w / 2 + "em)");
      face(b, front, u + d, v, w, d, "rotateX(90deg) translateZ(" + h / 2 + "em)");
      face(b, under, u + d + w, v, w, d, "rotateX(-90deg) translateZ(" + h / 2 + "em)");
      parent.appendChild(b);
    }
    // sendi: posisi dalam pixel skin, y negatif = ke atas dari telapak kaki
    function joint(cls, x, y, base, over, w, h, d, cy, grow) {
      var j = document.createElement("b");
      j.className = cls; j.style.left = x + "em"; j.style.top = y + "em";
      cube(j, base[0], base[1], w, h, d, cy, 0);
      cube(j, over[0], over[1], w, h, d, cy, grow);
      root.appendChild(j);
      return j;
    }
    var root = document.createElement("b"), aw = SLIM ? 3 : 4;
    root.className = "mc__root";
    joint("mc__leg", -2, -12, [0, 16], [0, 32], 4, 12, 4, 6, .5);
    joint("mc__leg", 2, -12, [16, 48], [0, 48], 4, 12, 4, 6, .5);
    joint("mc__body", 0, -18, [16, 16], [16, 32], 8, 12, 4, 0, .5);
    joint("mc__armr", -(4 + aw / 2), -22, [40, 16], [40, 32], aw, 12, 4, 4, .5);
    joint("mc__arml", 4 + aw / 2, -22, [32, 48], [48, 48], aw, 12, 4, 4, .5);
    var head = joint("mc__head", 0, -24, [0, 0], [32, 0], 8, 8, 8, -4, 1);
    mc.appendChild(root);

    // kepala menoleh ke kursor; hanya dihitung saat kursor bergerak
    if (!matchMedia("(hover: hover)").matches) return;
    var queued = false, mx = 0, my = 0;
    addEventListener("pointermove", function (e) {
      mx = e.clientX; my = e.clientY;
      if (queued || scrollY > innerHeight) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        var r = head.getBoundingClientRect();
        var yaw = Math.max(-45, Math.min(55, (mx - r.left) / innerWidth * 75 + 5));
        var pitch = Math.max(-22, Math.min(25, (r.top - my) / innerHeight * 45));
        head.style.transform = "rotateY(" + yaw.toFixed(1) + "deg) rotateX(" + pitch.toFixed(1) + "deg)";
      });
    }, { passive: true });
  }
})();

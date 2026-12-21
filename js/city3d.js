/*
 * Rickle City — render kota Minecraft 3D di hero (three.js, WebGL).
 * - Kota malam dibuat otomatis (prosedural): jalan, trotoar, gedung dengan jendela menyala,
 *   lampu jalan, pohon, mobil lewat, bulan dan bintang.
 * - Karakter memakai skin dari assets/skin.png (model slim/Alex). Kepala mengikuti kursor,
 *   sesekali melambaikan tangan.
 * - Kalau WebGL tidak tersedia, gambar latar biasa tetap tampil.
 *
 * Ubah file skin: ganti assets/skin.png (64x64). Kalau skin model lebar (Steve), set SLIM = false.
 */
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.min.js";

const SKIN_URL = "assets/skin.png";
const SLIM = true;

const canvas = document.getElementById("city3d");
const hero = document.getElementById("beranda");
if (canvas && hero) start().catch((e) => console.warn("city3d:", e));

async function start() {
  const t0 = performance.now();
  const small = innerWidth < 700;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, alpha: false, powerPreference: "high-performance" });
  } catch (e) {
    return; // tidak ada WebGL -> biarkan gambar latar
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1 : 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x121a36, 28, small ? 95 : 130);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);

  /* ================= Utilitas tekstur pixel ================= */
  let seed = 1337;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  function mkCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }
  function toTex(c, repeatX = 1, repeatY = 1) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = maxAniso;
    if (repeatX !== 1 || repeatY !== 1) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeatX, repeatY);
    }
    return t;
  }
  function shade([r, g, b], k) {
    return `rgb(${Math.max(0, Math.min(255, r * k)) | 0},${Math.max(0, Math.min(255, g * k)) | 0},${Math.max(0, Math.min(255, b * k)) | 0})`;
  }
  // isi area dengan warna dasar + noise; ditulis langsung ke ImageData (jauh lebih cepat dari fillRect per piksel)
  function noise(ctx, x, y, w, h, base, amt = 0.12) {
    const img = ctx.createImageData(w, h), d = img.data;
    for (let p = 0; p < w * h; p++) {
      const k = 1 + (rnd() - 0.5) * 2 * amt;
      d[p * 4] = Math.min(255, base[0] * k);
      d[p * 4 + 1] = Math.min(255, base[1] * k);
      d[p * 4 + 2] = Math.min(255, base[2] * k);
      d[p * 4 + 3] = 255;
    }
    ctx.putImageData(img, x, y);
  }

  /* Tekstur 16x16 sederhana (di-repeat) */
  function blockTex(drawFn, rx = 1, ry = 1) {
    const c = mkCanvas(16, 16);
    drawFn(c.getContext("2d"));
    return toTex(c, rx, ry);
  }
  const asphaltDraw = (g) => noise(g, 0, 0, 16, 16, [52, 55, 62], 0.14);
  const sidewalkDraw = (g) => {
    noise(g, 0, 0, 16, 16, [150, 150, 152], 0.06);
    g.fillStyle = "rgb(118,118,122)";
    g.fillRect(0, 0, 16, 1); g.fillRect(0, 0, 1, 16);
  };
  const grassDraw = (g) => noise(g, 0, 0, 16, 16, [44, 78, 40], 0.2);
  const leavesDraw = (g) => {
    noise(g, 0, 0, 16, 16, [38, 92, 40], 0.3);
    for (let i = 0; i < 18; i++) { g.fillStyle = "rgb(20,50,24)"; g.fillRect((rnd() * 16) | 0, (rnd() * 16) | 0, 1, 1); }
  };
  const barkDraw = (g) => {
    noise(g, 0, 0, 16, 16, [92, 68, 44], 0.15);
    g.fillStyle = "rgb(60,44,28)";
    for (let x = 1; x < 16; x += 4) g.fillRect(x, 0, 1, 16);
  };
  const glowstoneDraw = (g) => {
    noise(g, 0, 0, 16, 16, [255, 214, 140], 0.12);
    g.fillStyle = "rgb(255,246,214)"; g.fillRect(4, 4, 8, 8);
  };
  const metalDraw = (g) => noise(g, 0, 0, 16, 16, [40, 44, 52], 0.1);

  /* ================= Fasad gedung ================= */
  const STYLES = [
    { wall: [150, 74, 58], kind: "brick", trim: [205, 200, 190] },      // bata merah
    { wall: [128, 128, 132], kind: "stone", trim: [92, 92, 98] },      // batu
    { wall: [212, 214, 218], kind: "concrete", trim: [150, 155, 165] },// beton putih
    { wall: [58, 60, 70], kind: "deepslate", trim: [36, 38, 46] },     // gelap
    { wall: [214, 196, 150], kind: "sandstone", trim: [176, 156, 110] },// pasir
    { wall: [60, 90, 140], kind: "glass", trim: [40, 46, 60] },        // gedung kaca
  ];
  const LIT = [[255, 208, 120], [255, 190, 96], [255, 226, 160], [170, 210, 255], [255, 170, 90]];

  function drawWallBlock(g, x, y, st) {
    if (st.kind === "brick") {
      noise(g, x, y, 16, 16, st.wall, 0.1);
      g.fillStyle = shade(st.wall, 0.62);
      for (let r = 0; r < 4; r++) {
        g.fillRect(x, y + r * 4 + 3, 16, 1);
        const off = r % 2 ? 4 : 0;
        for (let c = 0; c < 2; c++) g.fillRect(x + ((off + c * 8) % 16), y + r * 4, 1, 3);
      }
    } else if (st.kind === "stone" || st.kind === "deepslate") {
      noise(g, x, y, 16, 16, st.wall, 0.12);
      g.fillStyle = shade(st.wall, 0.7);
      g.fillRect(x, y + 7, 16, 1); g.fillRect(x, y + 15, 16, 1);
      g.fillRect(x + 7, y, 1, 7); g.fillRect(x + 15, y + 8, 1, 7);
    } else {
      noise(g, x, y, 16, 16, st.wall, st.kind === "glass" ? 0.05 : 0.07);
    }
  }
  function drawWindow(g, e, x, y, st, lit, big) {
    const fx = big ? 1 : 3, fw = big ? 14 : 10;
    const fy = big ? 2 : 3, fh = big ? 14 : 10;
    g.fillStyle = shade(st.trim, 0.8);
    g.fillRect(x + fx - 1, y + fy - 1, fw + 2, fh + 2);
    if (lit) {
      const c = pick(LIT);
      for (let j = 0; j < fh; j++) {
        const k = 0.85 + 0.3 * (j / fh);
        g.fillStyle = shade(c, k);
        g.fillRect(x + fx, y + fy + j, fw, 1);
        e.fillStyle = shade(c, 0.95 * k);
        e.fillRect(x + fx, y + fy + j, fw, 1);
      }
      if (rnd() < 0.45) { // tirai / siluet
        g.fillStyle = shade(c, 0.55); e.fillStyle = shade(c, 0.4);
        const w2 = 2 + ((rnd() * 3) | 0);
        g.fillRect(x + fx, y + fy, w2, fh); e.fillRect(x + fx, y + fy, w2, fh);
      }
    } else {
      noise(g, x + fx, y + fy, fw, fh, [24, 34, 58], 0.12);
      g.fillStyle = "rgba(150,180,230,0.35)";
      for (let d = 0; d < 4; d++) g.fillRect(x + fx + 2 + d, y + fy + 1 + d, 1, 1);
    }
    g.fillStyle = shade(st.trim, 0.8);
    if (!big) { g.fillRect(x + fx + fw / 2 - 0.5, y + fy, 1, fh); }
  }

  /** Buat tekstur fasad untuk dinding W x H blok. */
  function facade(W, H, st, litChance) {
    const c = mkCanvas(W * 16, H * 16), e = mkCanvas(W * 16, H * 16);
    const g = c.getContext("2d"), ge = e.getContext("2d");
    ge.fillStyle = "#000"; ge.fillRect(0, 0, e.width, e.height);
    for (let by = 0; by < H; by++) {
      const fromBottom = H - 1 - by;
      for (let bx = 0; bx < W; bx++) {
        const x = bx * 16, y = by * 16;
        const edge = bx === 0 || bx === W - 1;
        drawWallBlock(g, x, y, edge && st.kind !== "glass" ? { ...st, wall: st.trim, kind: "stone" } : st);
        if (by === 0) { // atap/parapet
          g.fillStyle = shade(st.trim, 0.9); g.fillRect(x, y, 16, 4);
          g.fillStyle = shade(st.trim, 0.6); g.fillRect(x, y + 4, 16, 1);
          continue;
        }
        if (edge) continue;
        if (fromBottom === 0) { // lantai dasar: pintu + etalase
          const mid = Math.floor(W / 2);
          if (bx === mid) {
            g.fillStyle = shade(st.trim, 0.5); g.fillRect(x + 3, y + 2, 10, 14);
            noise(g, x + 4, y + 3, 8, 13, [70, 50, 34], 0.1);
            g.fillStyle = "rgb(230,200,120)"; g.fillRect(x + 10, y + 9, 1, 2);
          } else if (bx % 2 === 1) drawWindow(g, ge, x, y, st, rnd() < 0.7, true);
          continue;
        }
        if (st.kind === "glass") drawWindow(g, ge, x, y, st, rnd() < litChance * 0.7, true);
        else if (fromBottom % 2 === 1 && bx % 2 === 1) drawWindow(g, ge, x, y, st, rnd() < litChance, false);
      }
      // garis lantai untuk gedung kaca
      if (st.kind === "glass" && by > 0) {
        g.fillStyle = shade(st.trim, 1); g.fillRect(0, by * 16, W * 16, 1);
      }
    }
    return { map: toTex(c), emissiveMap: toTex(e) };
  }
  function roofTex(W, D, st) {
    const c = mkCanvas(W * 16, D * 16), g = c.getContext("2d");
    noise(g, 0, 0, c.width, c.height, [70, 72, 78], 0.14);
    g.fillStyle = shade(st.trim, 0.85);
    g.fillRect(0, 0, c.width, 6); g.fillRect(0, c.height - 6, c.width, 6);
    g.fillRect(0, 0, 6, c.height); g.fillRect(c.width - 6, 0, 6, c.height);
    return toTex(c);
  }

  const buildingGroup = new THREE.Group();
  scene.add(buildingGroup);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  function addBuilding(cx, cz, W, D, H, st, litChance = 0.4) {
    // sisi depan/belakang dan kiri/kanan memakai tekstur yang sama (hemat memori & waktu muat)
    const fW = facade(W, H, st, litChance), fW2 = fW;
    const fD = facade(D, H, st, litChance), fD2 = fD;
    const side = (f) => new THREE.MeshLambertMaterial({ map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff });
    const roof = new THREE.MeshLambertMaterial({ map: roofTex(W, D, st) });
    const mats = [side(fD), side(fD2), roof, roof, side(fW), side(fW2)];
    const m = new THREE.Mesh(boxGeo, mats);
    m.scale.set(W, H, D);
    m.position.set(cx, H / 2, cz);
    buildingGroup.add(m);
    // detail atap: AC / tangki air
    if (H > 6 && rnd() < 0.7) {
      const n = 1 + ((rnd() * 2) | 0);
      for (let i = 0; i < n; i++) {
        const b = new THREE.Mesh(boxGeo, metalMat);
        const s = 1 + rnd() * 1.4;
        b.scale.set(s, 0.8 + rnd(), s);
        b.position.set(cx + (rnd() - 0.5) * (W - 2.5), H + b.scale.y / 2, cz + (rnd() - 0.5) * (D - 2.5));
        buildingGroup.add(b);
      }
    }
  }
  const metalMat = new THREE.MeshLambertMaterial({ map: blockTex(metalDraw) });

  /* ================= Tata kota ================= */
  const ROAD = 3;          // setengah lebar jalan utama
  const WALK = 2.5;        // lebar trotoar
  const FAR = -150;
  const CROSS = [-24, -56, -88, -120]; // jalan simpang (sumbu z)
  const inCross = (z, pad = 0) => CROSS.some((c) => Math.abs(z - c) < 3 + pad);

  // tanah, jalan, simpang
  const flat = (tex, w, l, x, z, y = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshLambertMaterial({ map: tex }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };
  flat(blockTex(grassDraw, 120, 120), 240, 240, 0, -60, -0.02);
  flat(blockTex(asphaltDraw, ROAD * 2, 180), ROAD * 2, 180, 0, -60, 0);
  CROSS.forEach((cz) => flat(blockTex(asphaltDraw, 160, 6), 160, 6, 0, cz, 0.001));

  // marka jalan
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xe8c547 });
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xdfe3ea });
  for (let z = 14; z > FAR; z -= 3.2) {
    if (inCross(z, 1)) continue;
    const d = new THREE.Mesh(boxGeo, lineMat);
    d.scale.set(0.16, 0.02, 1.5); d.position.set(0, 0.01, z); scene.add(d);
  }
  CROSS.forEach((cz) => { // zebra cross
    for (let x = -ROAD + 0.5; x < ROAD; x += 1) {
      const s = new THREE.Mesh(boxGeo, whiteMat);
      s.scale.set(0.55, 0.02, 1.6); s.position.set(x, 0.01, cz + 4.4); scene.add(s);
    }
  });

  // trotoar
  const walkMat = new THREE.MeshLambertMaterial({ map: blockTex(sidewalkDraw) });
  function addWalk(x0, x1, z0, z1) {
    const w = x1 - x0, l = z0 - z1;
    const tex = blockTex(sidewalkDraw, w, l);
    const m = new THREE.Mesh(boxGeo, new THREE.MeshLambertMaterial({ map: tex }));
    m.scale.set(w, 0.18, l); m.position.set((x0 + x1) / 2, 0.09, (z0 + z1) / 2);
    scene.add(m);
  }
  const segments = [[16, CROSS[0] + 3]];
  for (let i = 0; i < CROSS.length; i++) segments.push([CROSS[i] - 3, (CROSS[i + 1] ?? FAR) + (CROSS[i + 1] ? 3 : 0)]);
  segments.forEach(([z0, z1]) => {
    addWalk(ROAD, ROAD + WALK, z0, z1);
    addWalk(-ROAD - WALK, -ROAD, z0, z1);
  });

  // gedung baris depan & belakang (kanan dan kiri)
  const frontX = ROAD + WALK + 0.5;
  function fillRow(sign, xStart, depthMin, depthMax, hMin, hMax, lit) {
    segments.forEach(([z0, z1]) => {
      let z = z0 - 0.5;
      while (z - 4 > z1) {
        const W = Math.min(5 + ((rnd() * 6) | 0), Math.floor(z - z1 - 0.5));
        if (W < 4) break;
        const D = depthMin + ((rnd() * (depthMax - depthMin)) | 0);
        const H = hMin + ((rnd() * (hMax - hMin)) | 0);
        const st = H > 22 && rnd() < 0.6 ? STYLES[5] : pick(STYLES.slice(0, 5));
        // W di sumbu z, D di sumbu x
        addBuilding(sign * (xStart + D / 2), z - W / 2, D, W, H, st, lit);
        z -= W + (rnd() < 0.3 ? 1 : 0);
      }
    });
  }
  fillRow(1, frontX, 6, 9, 5, 15, 0.42);
  fillRow(-1, frontX, 6, 9, 5, 15, 0.42);
  if (!small) {
    fillRow(1, frontX + 12, 7, 10, 12, 30, 0.35);
    fillRow(-1, frontX + 12, 7, 10, 12, 30, 0.35);
  }
  // menara skyline di kejauhan
  for (let i = 0; i < (small ? 6 : 12); i++) {
    const x = (rnd() < 0.5 ? -1 : 1) * (8 + rnd() * 40);
    const z = -125 - rnd() * 40;
    const W = 6 + ((rnd() * 5) | 0), H = 26 + ((rnd() * 26) | 0);
    addBuilding(x, z, W, W, H, rnd() < 0.5 ? STYLES[5] : STYLES[3], 0.3);
  }

  /* ================= Lampu jalan, pohon ================= */
  const glowTex = (() => {
    const c = mkCanvas(64, 64), g = c.getContext("2d");
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,230,170,1)"); r.addColorStop(0.25, "rgba(255,200,120,0.55)");
    r.addColorStop(1, "rgba(255,180,90,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const glowMat = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.35 });
  const postMat = new THREE.MeshLambertMaterial({ map: blockTex(metalDraw) });
  const lampMat = new THREE.MeshBasicMaterial({ map: blockTex(glowstoneDraw) });
  const leafMat = new THREE.MeshLambertMaterial({ map: blockTex(leavesDraw) });
  const barkMat = new THREE.MeshLambertMaterial({ map: blockTex(barkDraw) });
  const glows = [];

  function lamp(x, z) {
    const dir = x > 0 ? -1 : 1;
    const post = new THREE.Mesh(boxGeo, postMat);
    post.scale.set(0.2, 3.6, 0.2); post.position.set(x, 1.8, z); scene.add(post);
    const arm = new THREE.Mesh(boxGeo, postMat);
    arm.scale.set(0.9, 0.14, 0.14); arm.position.set(x + dir * 0.45, 3.55, z); scene.add(arm);
    const head = new THREE.Mesh(boxGeo, lampMat);
    head.scale.set(0.42, 0.26, 0.42); head.position.set(x + dir * 0.85, 3.42, z); scene.add(head);
    const s = new THREE.Sprite(glowMat);
    s.scale.set(2.6, 2.6, 1); s.position.copy(head.position); scene.add(s);
    glows.push(s);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), poolMat);
    p.rotation.x = -Math.PI / 2; p.position.set(x + dir * 0.85, 0.2, z); scene.add(p);
  }
  function tree(x, z) {
    const t = new THREE.Mesh(boxGeo, barkMat);
    t.scale.set(0.35, 1.8, 0.35); t.position.set(x, 1.05, z); scene.add(t);
    const l = new THREE.Mesh(boxGeo, leafMat);
    l.scale.set(1.7, 1.5, 1.7); l.position.set(x, 2.5, z); scene.add(l);
    const l2 = new THREE.Mesh(boxGeo, leafMat);
    l2.scale.set(1, 0.7, 1); l2.position.set(x, 3.5, z); scene.add(l2);
  }
  // area di sekitar karakter dikosongkan supaya tidak tertutup lampu/pohon
  const nearChar = (z) => z > -9 && z < 6;
  for (let z = 8; z > FAR + 10; z -= 11) {
    if (inCross(z, 2)) continue;
    if (!nearChar(z)) lamp(ROAD + 0.35, z);
    lamp(-ROAD - 0.35, z - 5.5);
    if (!inCross(z - 5, 2)) {
      if (!nearChar(z - 5)) tree(ROAD + WALK - 0.6, z - 5);
      tree(-ROAD - WALK + 0.6, z + 0.5);
    }
  }

  /* ================= Mobil ================= */
  function car(color) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(boxGeo, new THREE.MeshLambertMaterial({ color }));
    body.scale.set(1.7, 0.6, 3.6); body.position.y = 0.62; g.add(body);
    const cab = new THREE.Mesh(boxGeo, new THREE.MeshLambertMaterial({ color: 0x1b2438 }));
    cab.scale.set(1.5, 0.55, 1.9); cab.position.set(0, 1.18, -0.2); g.add(cab);
    const wheelMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
    [[-0.85, 1.1], [0.85, 1.1], [-0.85, -1.1], [0.85, -1.1]].forEach(([x, z]) => {
      const w = new THREE.Mesh(boxGeo, wheelMat); w.scale.set(0.25, 0.55, 0.55); w.position.set(x, 0.3, z); g.add(w);
    });
    const head = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    const tail = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
    [-0.55, 0.55].forEach((x) => {
      const h = new THREE.Mesh(boxGeo, head); h.scale.set(0.35, 0.16, 0.05); h.position.set(x, 0.7, 1.81); g.add(h);
      const s = new THREE.Sprite(glowMat); s.scale.set(1.6, 1.6, 1); s.position.set(x, 0.7, 1.95); g.add(s);
      const t = new THREE.Mesh(boxGeo, tail); t.scale.set(0.35, 0.14, 0.05); t.position.set(x, 0.72, -1.81); g.add(t);
    });
    scene.add(g);
    return g;
  }
  const cars = [
    { g: car(0x2f6fdc), lane: 1.5, dir: 1, speed: 9, z: -100 },
    { g: car(0xc23b3b), lane: -1.5, dir: -1, speed: 7, z: 0 },
    { g: car(0xe0e0e0), lane: 1.5, dir: 1, speed: 9, z: -30 },
  ];
  cars.forEach((c) => { c.g.rotation.y = c.dir > 0 ? 0 : Math.PI; });

  /* ================= Langit: gradasi, bintang, bulan ================= */
  {
    const c = mkCanvas(2, 256), g = c.getContext("2d");
    const lg = g.createLinearGradient(0, 0, 0, 256);
    lg.addColorStop(0, "#03050d"); lg.addColorStop(0.55, "#0d1430"); lg.addColorStop(1, "#24305e");
    g.fillStyle = lg; g.fillRect(0, 0, 2, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    scene.background = t;

    const n = small ? 300 : 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = rnd() * Math.PI * 2, ph = rnd() * Math.PI * 0.42;
      pos[i * 3] = Math.cos(th) * Math.sin(ph) * 300;
      pos[i * 3 + 1] = Math.cos(ph) * 300 * 0.9 + 25;
      pos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * 300;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false }));
    scene.add(stars);

    const mc = mkCanvas(16, 16), mg = mc.getContext("2d");
    noise(mg, 0, 0, 16, 16, [232, 236, 245], 0.05);
    mg.fillStyle = "rgb(190,196,210)"; mg.fillRect(4, 5, 3, 3); mg.fillRect(10, 9, 2, 2); mg.fillRect(6, 11, 2, 2);
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: toTex(mc), fog: false }));
    moon.scale.set(14, 14, 1); moon.position.set(-60, 95, -230); scene.add(moon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x9fb8ff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.5, fog: false, depthWrite: false }));
    halo.scale.set(60, 60, 1); halo.position.copy(moon.position); scene.add(halo);
  }

  /* ================= Cahaya ================= */
  scene.add(new THREE.HemisphereLight(0x5b6fb0, 0x141018, 1.25));
  const moonLight = new THREE.DirectionalLight(0xaac0ff, 1.1);
  moonLight.position.set(-30, 50, 20); scene.add(moonLight);
  const fill = new THREE.DirectionalLight(0xffc890, 0.35);
  fill.position.set(20, 10, 30); scene.add(fill);

  /* ================= Karakter dari skin ================= */
  const player = await buildPlayer(SKIN_URL);
  const charPos = new THREE.Vector3(ROAD + 1.15, 0.18, -4.5);
  player.root.position.copy(charPos);
  player.root.rotation.y = -0.3;
  scene.add(player.root);
  // lampu sorot hangat + cahaya tepi biru supaya karakter menonjol
  const key = new THREE.PointLight(0xffd6a0, 9, 9, 1.6);
  key.position.set(charPos.x - 1.6, 2.8, charPos.z + 2.2); scene.add(key);
  const rim = new THREE.PointLight(0x6ea8ff, 6, 7, 1.6);
  rim.position.set(charPos.x + 1.2, 2.4, charPos.z - 1.8); scene.add(rim);
  // bayangan lembut di kaki
  {
    const c = mkCanvas(64, 64), g = c.getContext("2d");
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(0,0,0,0.55)"); r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.set(charPos.x, 0.19, charPos.z); scene.add(sh);
  }

  /* ================= Kamera, ukuran layar, interaksi ================= */
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", (e) => {
    pointer.x = (e.clientX / innerWidth) * 2 - 1;
    pointer.y = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });

  const camBase = new THREE.Vector3(), lookBase = new THREE.Vector3();
  function layout() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const portrait = camera.aspect < 0.9;
    camera.fov = portrait ? 62 : 42;
    camera.updateProjectionMatrix();
    // posisi kamera dihitung dari posisi karakter supaya karakter selalu terlihat
    if (portrait) {   // HP: karakter di bawah, sedikit ke kanan
      camBase.set(charPos.x - 0.5, 1.5, charPos.z + 6.8);
      lookBase.set(charPos.x - 1.1, 12.5, -30);
    } else {          // desktop: karakter di sepertiga kanan layar
      camBase.set(charPos.x - 2.0, 1.7, charPos.z + 6.2);
      lookBase.set(charPos.x - 2.8, 4.4, -40);
    }
  }
  layout();
  addEventListener("resize", layout);

  /* ================= Loop animasi ================= */
  let last = performance.now();
  let running = false, visible = true, raf = 0, elapsed = 0;
  const headTarget = new THREE.Vector3();

  function frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    elapsed += dt;
    pointer.sx += (pointer.x - pointer.sx) * 0.06;
    pointer.sy += (pointer.y - pointer.sy) * 0.06;

    // kamera bergoyang pelan + parallax kursor
    camera.position.set(
      camBase.x + Math.sin(elapsed * 0.15) * 0.35 + pointer.sx * 0.5,
      camBase.y + Math.sin(elapsed * 0.21) * 0.12 - pointer.sy * 0.25,
      camBase.z
    );
    camera.lookAt(lookBase.x + pointer.sx * 1.5, lookBase.y - pointer.sy * 0.8, lookBase.z);

    // mobil
    cars.forEach((c) => {
      c.z += c.dir * c.speed * dt;
      if (c.dir > 0 && c.z > 20) c.z = FAR + 10;
      if (c.dir < 0 && c.z < FAR + 10) c.z = 20;
      c.g.position.set(c.lane, 0, c.z);
    });

    // lampu sedikit berkedip
    glows.forEach((s, i) => { const k = 2.5 + Math.sin(elapsed * 3 + i * 1.7) * 0.08; s.scale.set(k, k, 1); });

    // karakter: napas, ayun tangan, kepala ikut kursor, sesekali melambai
    const p = player;
    const breathe = Math.sin(elapsed * 1.6);
    p.body.position.y = p.bodyY + breathe * 0.006;
    p.armR.rotation.z = 0.06 + breathe * 0.03;
    p.armL.rotation.z = -0.06 - breathe * 0.03;
    p.armL.rotation.x = Math.sin(elapsed * 0.9) * 0.05;
    const wave = (elapsed % 9) / 9; // 0..1, melambai di awal tiap 9 detik
    if (wave < 0.22 && !reduceMotion) {
      const k = Math.sin((wave / 0.22) * Math.PI);           // naik lalu turun
      p.armR.rotation.x = -2.6 * k;
      p.armR.rotation.z = 0.06 + Math.sin(elapsed * 14) * 0.35 * k;
    } else {
      p.armR.rotation.x = Math.sin(elapsed * 0.9 + 1) * 0.05;
    }
    // kepala melihat ke arah kamera + kursor
    headTarget.set(camera.position.x + pointer.sx * 6, camera.position.y + 0.6 - pointer.sy * 3, camera.position.z);
    const local = p.root.worldToLocal(headTarget.clone()).sub(p.headPivot.position);
    const yaw = Math.atan2(local.x, local.z), pitch = -Math.atan2(local.y, Math.hypot(local.x, local.z));
    p.headPivot.rotation.y += (THREE.MathUtils.clamp(yaw, -0.9, 0.9) - p.headPivot.rotation.y) * 0.1;
    p.headPivot.rotation.x += (THREE.MathUtils.clamp(pitch, -0.5, 0.4) - p.headPivot.rotation.x) * 0.1;

    renderer.render(scene, camera);
    if (running) raf = requestAnimationFrame(frame);
  }
  function setRunning(on) {
    if (reduceMotion) on = false;
    if (on === running) return;
    running = on;
    if (on) { last = performance.now(); raf = requestAnimationFrame(frame); } else cancelAnimationFrame(raf);
  }
  frame(); // render pertama
  canvas.classList.add("is-ready");
  canvas.dataset.buildMs = Math.round(performance.now() - t0);

  new IntersectionObserver((en) => { visible = en[0].isIntersecting; setRunning(visible && !document.hidden); })
    .observe(hero);
  document.addEventListener("visibilitychange", () => setRunning(visible && !document.hidden));
  setRunning(true);
}

/* ================= Model pemain Minecraft dari skin 64x64 ================= */
async function buildPlayer(url) {
  const img = await new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url;
  });
  const tex = new THREE.Texture(img);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  const baseMat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5 });
  const overMat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide });
  const PX = 1 / 16;

  // Box dengan UV skin: (u,v) pojok kiri atas area di skin, ukuran w,h,d dalam pixel
  function skinBox(u, v, w, h, d, inflate, mat) {
    const g = new THREE.BoxGeometry((w + inflate * 2) * PX, (h + inflate * 2) * PX, (d + inflate * 2) * PX);
    const rect = (x, y, rw, rh) => [x, y, x + rw, y + rh];
    // urutan muka three.js: +x, -x, +y, -y, +z, -z
    const faces = [
      rect(u + d + w, v + d, d, h), // +x = sisi kiri pemain
      rect(u, v + d, d, h),         // -x = sisi kanan pemain
      rect(u + d, v, w, d),         // atas
      rect(u + d + w, v, w, d),     // bawah
      rect(u + d, v + d, w, h),     // depan
      rect(u + d * 2 + w, v + d, w, h), // belakang
    ];
    const uv = g.attributes.uv;
    faces.forEach(([x0, y0, x1, y1], f) => {
      const tl = [x0 / 64, 1 - y0 / 64], tr = [x1 / 64, 1 - y0 / 64];
      const bl = [x0 / 64, 1 - y1 / 64], br = [x1 / 64, 1 - y1 / 64];
      const set = f === 3 ? [bl, br, tl, tr] : [tl, tr, bl, br]; // muka bawah dibalik
      set.forEach((p, i) => uv.setXY(f * 4 + i, p[0], p[1]));
    });
    uv.needsUpdate = true;
    return new THREE.Mesh(g, mat);
  }
  // bagian tubuh = lapisan dasar + lapisan luar (overlay)
  function part(base, over, w, h, d, inflate) {
    const grp = new THREE.Group();
    grp.add(skinBox(base[0], base[1], w, h, d, 0, baseMat));
    grp.add(skinBox(over[0], over[1], w, h, d, inflate, overMat));
    return grp;
  }

  const aw = SLIM ? 3 : 4;
  const root = new THREE.Group();

  const legR = new THREE.Group(), legL = new THREE.Group();
  legR.position.set(-2 * PX, 12 * PX, 0); legL.position.set(2 * PX, 12 * PX, 0);
  const lr = part([0, 16], [0, 32], 4, 12, 4, 0.25); lr.position.y = -6 * PX; legR.add(lr);
  const ll = part([16, 48], [0, 48], 4, 12, 4, 0.25); ll.position.y = -6 * PX; legL.add(ll);

  const body = part([16, 16], [16, 32], 8, 12, 4, 0.25);
  const bodyY = 18 * PX;
  body.position.y = bodyY;

  const armR = new THREE.Group(), armL = new THREE.Group();
  armR.position.set(-(4 + aw / 2) * PX, 22 * PX, 0); armL.position.set((4 + aw / 2) * PX, 22 * PX, 0);
  const ar = part([40, 16], [40, 32], aw, 12, 4, 0.25); ar.position.y = -4 * PX; armR.add(ar);
  const al = part([32, 48], [48, 48], aw, 12, 4, 0.25); al.position.y = -4 * PX; armL.add(al);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 24 * PX, 0);
  const head = part([0, 0], [32, 0], 8, 8, 8, 0.5); head.position.y = 4 * PX; headPivot.add(head);

  root.add(legR, legL, body, armR, armL, headPivot);
  root.scale.setScalar(1.0);
  return { root, body, bodyY, armR, armL, headPivot };
}

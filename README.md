# Website Rickle City Roleplay

Website statis (HTML + CSS + JS biasa) dengan hero kota Minecraft dan fungsi API berbahasa **Rust** untuk server Minecraft roleplay **Rickle City**.
Siap di-deploy ke **Vercel** lewat **GitHub**, dengan domain **ricklecity.my.id**.

## Isi folder

```
ricklecity-website/
├─ index.html        semua isi halaman (hero, tentang, zona, rules, galeri, tim, tiket)
├─ css/style.css     tampilan (warna utama ada di bagian :root paling atas)
├─ js/config.js      PENGATURAN: IP server, versi, link Discord   <- paling sering diedit
├─ js/main.js        sidebar, navbar, salin IP, tab rules, pencarian, galeri, form tiket
├─ js/hero.js        layar pembuka + karakter hero dari skin (CSS 3D, tanpa library)
├─ api/status.rs     fungsi Vercel (Rust): ping server Minecraft + jumlah member Discord (cache 30 detik)
├─ api/panel.rs      fungsi Vercel (Rust): dashboard staf, tiket chat, isi web
├─ src/lib.rs        logika dashboard + tes otomatis
├─ panel.html        dashboard staf (/panel)
├─ link.html         link akun Minecraft: kode /linkweb, level, EXP (/link)
├─ tiket.html        chat tiket untuk pemain (/tiket)
├─ Cargo.toml        daftar library Rust untuk fungsi di folder api/
├─ assets/           logo, logo judul (logo-title.webp), skin karakter (skin.png), gambar galeri
├─ vercel.json       pengaturan Vercel (cache gambar + header keamanan)
└─ README.md         panduan ini
```

## Edit cepat

| Mau ubah apa | Buka file | Caranya |
|---|---|---|
| IP server, versi, link Discord | `js/config.js` | ganti teks di dalam tanda kutip |
| Matikan status online/offline | `js/config.js` | `showStatus: false` |
| Tambah / ubah aturan | `index.html` | cari bagian `RULES`, salin satu blok `<details class="rule">...</details>` lalu ganti isinya |
| Zona (Green / Yellow / Red) | `index.html` | cari bagian `ZONA` |
| Tambah gambar galeri | `index.html` + `assets/img/` | taruh gambar di `assets/img`, lalu salin satu baris `<figure class="shot">` |
| Ganti skin karakter di hero | `assets/skin.png` | timpa dengan skin 64x64 baru. Kalau skin model lebar (Steve), ubah `SLIM = false` di `js/hero.js` |
| Ganti gambar kota di hero | `assets/img/` | timpa `kota-wide.webp` (1920x1080) dan `kota-tall.webp` (900x1600, untuk HP) |
| Ganti logo RK | `assets/` | timpa `rk.webp` (navbar + layar pembuka) dan `favicon.png` |
| Ganti warna utama | `css/style.css` | ubah `--accent` di bagian `:root` |

> IP server di `js/config.js` adalah `ricklecity.my.id`. Status di hero ("Online · x pemain") membaca IP itu lewat api.mcsrvstat.us.
>
> **Catatan DNS:** domain `ricklecity.my.id` dipakai bersama. Website memakai record `A @` (ke Vercel), sedangkan server Minecraft memakai record **SRV** `_minecraft._tcp` (ke `dolphin.skyes.id` port `25623`). Keduanya tidak bentrok, jadi **jangan hapus record SRV itu** di Cloudflare.

**Statistik live** (pemain online, kapasitas, member & online Discord) diambil dari `/api/status`, diperbarui tiap 60 detik (`refreshSeconds` di `js/config.js`).
Server dibaca langsung lewat record SRV `ricklecity.my.id`; Discord dibaca dari kode undangan di link `discord`.
Kalau link undangan Discord diganti atau kedaluwarsa, ganti juga di `js/config.js` (dan opsional env `DISCORD_INVITE` di Vercel). Pakai undangan **Never expire** supaya angka Discord tidak hilang.

## Dashboard staf dan tiket

- **Dashboard:** `ricklecity.my.id/panel`. Admin bisa menjawab tiket dan mengedit web. Dev juga bisa mengelola akun, menghapus tiket, melihat riwayat, dan mengunduh backup.
- **Edit web dari dashboard** menggantikan teks di `index.html`. Bagian yang sudah diedit di dashboard tidak ikut berubah kalau `index.html` diubah, sampai kamu klik **Kembalikan ke bawaan**.
- **Akun baru / lupa password:** dev membuat link di menu Akun. Link berlaku 48 jam dan sekali pakai.
- **Tiket:** form di halaman utama membuat tiket, lalu pemain mendapat link chat pribadi `/tiket#nomor.kunci`. Tiket baru dan balasan pemain juga muncul di Discord.
- **Database:** Redis di Vercel (tab Storage). Paket gratis 30 MB, jadi unduh backup secara berkala dari menu Riwayat.

Environment Variables di Vercel: `REDIS_URL` (otomatis dari Storage), `DISCORD_TICKET_WEBHOOK` (notifikasi Discord), `SERVER_KEY_HASH` (sha256 kunci server Minecraft untuk /linkweb), `PANEL_SETUP_HASH` (hanya dipakai untuk membuat akun dev pertama).

Tips gambar: pakai ukuran lebar ±1600px untuk versi besar dan ±720px untuk versi kecil (`-sm.webp`), format `.webp` supaya ringan.

## Coba di komputer sendiri

Bisa langsung klik dua kali `index.html`. Supaya semua fitur jalan seperti di internet, jalankan server lokal di folder ini:

```powershell
python -m http.server 5173 --bind 127.0.0.1
```

Lalu buka http://127.0.0.1:5173

---

## Langkah 1: Buat repo GitHub dan push

**Cara termudah (tanpa perintah, lewat browser):**

1. Login ke https://github.com → tombol **+** di kanan atas → **New repository**.
2. Nama repo misalnya `ricklecity-website`, pilih **Public** atau **Private**, lalu **Create repository**.
3. Di halaman repo yang masih kosong, klik **uploading an existing file**.
4. Buka folder `ricklecity-website`, pilih **semua isi di dalamnya** (bukan foldernya), seret ke halaman GitHub.
   Pastikan folder `css`, `js`, dan `assets` ikut terunggah.
5. Klik **Commit changes**.

**Cara dengan Git (kalau sudah install Git):**

```powershell
cd "C:\Users\HP\Downloads\ricklecity-website"
```

```powershell
git init
```

```powershell
git add .
```

```powershell
git commit -m "Website Rickle City"
```

```powershell
git branch -M main
```

```powershell
git remote add origin https://github.com/USERNAME/ricklecity-website.git
```

```powershell
git push -u origin main
```

Ganti `USERNAME` dengan username GitHub kamu.

## Langkah 2: Import ke Vercel

1. Buka https://vercel.com → **Sign Up / Log In with GitHub**.
2. Klik **Add New… → Project**.
3. Di daftar repo, pilih `ricklecity-website` → **Import**.
   (Kalau repo tidak muncul, klik **Adjust GitHub App Permissions** dan beri akses ke repo itu.)
4. Pengaturan:
   - **Framework Preset:** `Other`
   - **Root Directory:** `./`
   - **Build Command** dan **Output Directory:** biarkan kosong
5. Klik **Deploy**. Sekitar 1 menit kemudian website online di alamat seperti `ricklecity-website.vercel.app`.

Setelah ini, setiap kali kamu mengubah file di GitHub (upload ulang atau `git push`), Vercel otomatis memperbarui website.

## Langkah 3: Pasang domain ricklecity.my.id

### 3a. Tambah domain di Vercel

1. Di Vercel, buka project → **Settings → Domains**.
2. Ketik `ricklecity.my.id` → **Add**.
3. Kalau ditanya, pilih opsi yang menambahkan juga `www.ricklecity.my.id` dan **redirect** ke `ricklecity.my.id`.
4. Vercel akan menampilkan record DNS yang perlu diisi. **Pakai angka yang ditampilkan Vercel** kalau berbeda dari tabel di bawah.

### 3b. Isi DNS

Domain ini sudah memakai **Cloudflare** (nameserver `angelina.ns.cloudflare.com` dan `johnathan.ns.cloudflare.com`), jadi DNS diatur di Cloudflare, bukan di registrar:
Cloudflare → pilih `ricklecity.my.id` → **DNS → Records** → **Add record**.
Untuk record website, set **Proxy status = DNS only** (awan abu-abu), supaya SSL Vercel tidak bentrok.

| Type | Name / Host | Value / Target | TTL |
|---|---|---|---|
| `A` | `@` | `76.76.21.21` | 3600 (atau Auto) |
| `CNAME` | `www` | `cname.vercel-dns.com` | 3600 (atau Auto) |

Catatan:
- `@` artinya domain utama (`ricklecity.my.id`). Ada panel yang memintamu mengosongkan kolom Name, atau menulis `ricklecity.my.id`. Ikuti petunjuk panelnya.
- **Hapus** record `A` atau `CNAME` lama untuk `@` dan `www` yang mengarah ke tempat lain (misalnya parkir domain bawaan registrar). Kalau tidak dihapus, domain bisa nyasar.
- Kalau Vercel menampilkan IP atau target CNAME yang berbeda (misalnya `xxxx.vercel-dns-017.com`), pakai yang dari Vercel.

**Jangan ubah record SRV server Minecraft** (`_minecraft._tcp` → `dolphin.skyes.id:25623`). Minecraft Java membaca SRV dulu, jadi pemain tetap bisa masuk lewat `ricklecity.my.id` walaupun `A @` mengarah ke Vercel.

### 3c. Tunggu dan cek

- Perubahan DNS biasanya aktif dalam 5–30 menit, paling lama 24–48 jam.
- Di **Settings → Domains** Vercel, status domain berubah jadi **Valid Configuration** (centang biru).
- Sertifikat HTTPS (gembok) dibuat otomatis oleh Vercel, tidak perlu pengaturan tambahan.
- Cek dari komputer: `nslookup ricklecity.my.id` harus menunjukkan `76.76.21.21`.

```powershell
nslookup ricklecity.my.id
```

### Alternatif: pakai Nameserver Vercel

Kalau registrar mengizinkan ganti nameserver, kamu bisa mengganti nameserver domain ke `ns1.vercel-dns.com` dan `ns2.vercel-dns.com`. Semua DNS lalu diatur dari Vercel.
**Hati-hati:** setelah itu record server Minecraft (`play`, SRV, dll.) juga harus dibuat ulang di Vercel (**Settings → Domains → ricklecity.my.id → DNS Records**). Kalau ragu, pakai cara A + CNAME di atas saja.

## Masalah umum

| Masalah | Solusi |
|---|---|
| Domain "Invalid Configuration" di Vercel | Cek record `A @` dan `CNAME www` sudah benar dan record lama sudah dihapus. Tunggu propagasi. |
| Gambar tidak muncul setelah deploy | Nama file di GitHub harus sama persis besar-kecil hurufnya dengan yang di `index.html`. |
| Perubahan tidak tampil | Tekan Ctrl+F5 di browser, atau cek tab **Deployments** di Vercel apakah deploy terakhir berhasil. |
| Status selalu "Server offline" | Pastikan IP di `js/config.js` benar dan server menyala, atau set `showStatus: false`. |

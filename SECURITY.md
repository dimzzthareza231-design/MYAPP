# Kebijakan Keamanan

MYITARU SIMK mengelola data kesehatan yang bersifat sensitif (rekam medis, identitas
pasien, data kepegawaian). Keamanan dan kerahasiaan data adalah prioritas utama.

## Versi yang Didukung

Perbaikan keamanan hanya diberikan untuk versi terbaru di branch `main`.

| Versi        | Didukung |
| ------------ | -------- |
| 1.x (`main`) | ✅       |
| < 1.0        | ❌       |

## Melaporkan Celah Keamanan

**Jangan** membuka _issue_, _pull request_, atau diskusi publik untuk celah keamanan.

Laporkan secara privat lewat
[Private vulnerability reporting](https://github.com/dimzzthareza231-design/MYITARU-APP/security/advisories/new)
di GitHub. Sertakan:

- Jenis celah (mis. XSS, SQL injection, bypass autentikasi/RBAC, kebocoran data).
- Lokasi: file, endpoint, atau URL yang terdampak.
- Langkah reproduksi atau _proof of concept_ yang minimal.
- Dampak yang mungkin terjadi.
- Saran perbaikan, bila ada.

**Jangan** sertakan data pasien atau karyawan asli dalam laporan; gunakan data contoh.

### Proses Penanganan

| Tahap                      | Target waktu                 |
| -------------------------- | ---------------------------- |
| Konfirmasi laporan         | ≤ 7 hari kerja               |
| Penilaian & tingkat risiko | ≤ 14 hari kerja              |
| Perbaikan celah kritis     | Secepatnya, target ≤ 30 hari |
| Publikasi advisory         | Setelah perbaikan dirilis    |

Pelapor akan diberi kabar perkembangan dan, bila bersedia, dicantumkan namanya di
advisory keamanan.

### _Safe Harbor_

Riset keamanan yang dilakukan dengan itikad baik sesuai kebijakan ini tidak akan
dipermasalahkan, selama kamu:

- Hanya menguji pada instalasi milikmu sendiri atau data contoh, bukan data produksi.
- Tidak mengakses, mengubah, atau menyimpan data milik orang lain.
- Tidak melakukan serangan _denial of service_, _spam_, atau rekayasa sosial.
- Memberi waktu yang wajar untuk perbaikan sebelum mengungkap celah ke publik.

## Cakupan

**Termasuk:** kode di repositori ini (frontend React, server Express, Worker Cloudflare,
backend FastAPI) dan domain resmi `*.myitaru.my.id`.

**Tidak termasuk:** layanan pihak ketiga (Google Gemini, Firebase, Fonnte, BPJS,
SatuSehat, Cloudflare), temuan dari pemindai otomatis tanpa bukti dampak, serta celah
yang memerlukan perangkat korban yang sudah disusupi.

## Praktik Keamanan dalam Proyek

**Secret & konfigurasi**

- Secret disimpan sebagai `wrangler secret put` (produksi) atau file `.env` lokal yang
  di-_ignore_ Git, tidak pernah di dalam kode. Daftar variabel ada di `.env.example`.
- `.env.cloudflare` hanya berisi nilai publik untuk build frontend.

**Autentikasi & otorisasi**

- Sesi staf ditandatangani HMAC (`STAFF_SESSION_SECRET`) dan kata sandi disimpan dengan
  hash PBKDF2.
- Akses aplikasi inti memakai RBAC per peran, dengan MFA untuk peran klinis & admin.
- Isolasi domain: web publik tidak dapat membuka halaman atau API aplikasi inti dan
  portal karyawan (`cloudflare/app/access.ts`).
- Form publik dilindungi Cloudflare Turnstile dan pembatasan laju (_rate limiting_).

**Data**

- Data tiap aplikasi dipisahkan ke database D1 berbeda (publik, inti, karyawan, pasien).
- Log backend tidak mencatat payload, identifier di URL, maupun query string.
- Data di repositori adalah data contoh (dummy).

**Rantai pasok & pemindaian**

- Dependabot memeriksa dependensi npm, pip, dan GitHub Actions setiap minggu.
- CodeQL memindai JavaScript/TypeScript, Python, dan workflow Actions.
- CI menjalankan typecheck, test, migrasi, dan build pada setiap PR.

## Panduan untuk Kontributor & Pengguna

- Jangan meng-commit secret, token, file `.env`, atau data pasien asli. Bila tidak
  sengaja ter-commit, segera cabut (_rotate_) kredensialnya; menghapus commit saja tidak
  cukup.
- Jalankan `npm audit` dan perbarui dependensi yang rentan sebelum rilis.
- Gunakan secret acak yang kuat (`openssl rand -hex 32`) dan berbeda untuk setiap
  lingkungan.
- Saat memakai aplikasi ini di fasilitas kesehatan nyata, pastikan kepatuhan pada
  Permenkes No. 24 Tahun 2022 tentang Rekam Medis dan UU No. 27 Tahun 2022 tentang
  Pelindungan Data Pribadi, termasuk enkripsi, cadangan data, dan audit akses.

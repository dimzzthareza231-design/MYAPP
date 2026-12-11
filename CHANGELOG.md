# Changelog

Semua perubahan penting pada proyek ini dicatat di berkas ini.

Format mengikuti [Keep a Changelog](https://keepachangelog.com/id/1.1.0/) dan proyek ini
memakai [Semantic Versioning](https://semver.org/lang/id/). Setiap entri dikelompokkan
menjadi: **Ditambahkan**, **Diubah**, **Diperbaiki**, **Dihapus**, dan **Keamanan**.

## [Unreleased]

### Ditambahkan

- **Backend Python (FastAPI)** sebagai migrasi bertahap: fondasi database + Alembic,
  verifikasi sesi staf (`GET /api/staff/session`), gateway auth staf yang dibatasi,
  12 route AI Engine `POST /api/ai/*` untuk uji berdampingan, dan pilot _patient registry_
  terisolasi. Express tetap melayani trafik produksi.
- **Integrasi SatuSehat** (sandbox Kemenkes, FHIR).
- **WhatsApp** via Fonnte: kirim QR pendaftaran & tagihan, gateway WA langsung untuk staf,
  kirim cepat, dan notifikasi APAM.
- **Aplikasi pasien** di D1 baru (`myitaru-app-pasien`): akun, riwayat janji temu, tagihan,
  dan dokumen.
- **Check-in online** dengan QR pasien bertanda tangan di aplikasi inti.
- **Agen AI**: _intake_ pra-kunjungan dengan titik periksa pasien & staf, AI scribe yang
  menunggu persetujuan dokter, dan agen pasca-kunjungan dengan pengingat minum obat
  (cron Worker tiap 10 menit) serta eskalasi ke klinik.
- Keamanan resep berbasis aturan (interaksi obat).
- Operasi multi-cabang dan pusat komando _real-time_.
- RBAC per modul di sisi server dan sesi staf server-side untuk setiap API aplikasi inti.
- Persistensi data API ke Cloudflare D1 (`src/server/persistence.ts`): store inti →
  `myitaru-app-inti`, portal pasien → `myitaru-web-publik`, portal karyawan →
  `myitaru-app-karyawan` (tabel `app_state`).
- Sistem QR terpadu (`src/utils/qr.ts`): kode verifikasi deterministik dengan checksum,
  halaman publik `/verify/:code`, dan API `/api/public/verify/:code`; QR asli pada kwitansi,
  hasil lab, etiket obat, tagihan QRIS (simulasi), dan Virtual Account.
- Unit test TypeScript dan Python; Prettier, Dependabot, CODEOWNERS, dan CodeQL; CI kini
  menjalankan test, migrasi Alembic, dan build image Python.
- Dokumentasi: panduan instalasi lengkap (lokal, Docker, deploy Cloudflare), tabel
  pemecahan masalah, `.env.example` berisi semua variabel beserta keterangan, dan
  panduan kontribusi yang diperluas.

### Diubah

- Setiap aplikasi dilayani di subdomain `db-*` (`db-publik`, `db-inti`, `db-karyawan`);
  `/` diarahkan ke aplikasi yang sesuai. Domain lama tetap dilayani.
- Model AI utama kini `gemini-3.1-flash-lite` (lalu `gemini-3.5-flash-lite`,
  `gemini-4-hydrogen`) dengan _thinking_ minimal; urutan dapat diatur via `GEMINI_MODELS`.
- Semua nama klinik/rumah sakit diseragamkan menjadi MYITARU.
- `cloudflare/app/upload_assets.py` membaca `CLOUDFLARE_API_TOKEN` untuk autentikasi
  upload aset ke KV.

### Diperbaiki

- Aplikasi pasien tidak lagi menampilkan data klinis karangan kepada pasien sungguhan.
- Panggilan Gemini kini punya timeout 15 dtk per model, anggaran total 30 dtk, rantai
  model cadangan, dan _cooldown_ untuk model yang gagal.
- Dokumen ber-QR terbitan MYITARU memakai cap resmi MYITARU (`MyitaruStamp`) — rekam
  medis, resep, kwitansi, SEP, hasil lab & radiologi, etiket, surat pesanan —
  menggantikan klaim "Tersertifikasi Kemenkes RI", "BSrE BSSN", dan sejenisnya. Hasil
  radiologi kini memuat QR verifikasi.
- Notifikasi palsu diganti aksi nyata atau status jujur:
  - Tombol "Simpan konfigurasi" bridging (Anjungan, APAM, Duitku, BPJS EMR, HFIS, Orthanc,
    BSrE, Vedika, Veronisa, WhatsApp, SatuSehat, VClaim) benar-benar menyimpan dan memuat
    ulang nilai.
  - Klaim "terkirim/terverifikasi" ke BPJS, SatuSehat, PACS, WhatsApp, BSrE, SIRANAP, KFA
    yang hanya `setTimeout` kini berlabel "mode simulasi".
  - Pencarian VClaim & CSSD, unduh PDF kwitansi, salin tautan KIS, telepon & navigasi
    faskes, cetak label lab, export CSV SIPNAP, ping latensi edge, General Consent, serta
    log nilai kritis & laporan suara ke audit trail kini berfungsi.
- Scanner QR: parser URL/JSON/skema, tanpa pencocokan nama pasien, BarcodeDetector + jsQR
  diperkecil, kamera dilepas saat modal ditutup, pesan HTTPS/izin yang jelas.
- Kode verifikasi acak yang berubah tiap render dan domain verifikasi yang salah.
- Struktur direktori di README disesuaikan dengan isi repositori.

### Dihapus

- Kode mati, dependensi tak terpakai, dan skrip rusak.
- Sisa template AI Studio (`metadata.json`, `firebase-blueprint.json`), `bun.lock`
  (proyek memakai npm), serta konfigurasi Vercel (`vercel.json`, skrip
  `vercel-build:core`) — deploy kini hanya ke Cloudflare.

### Keamanan

- Web publik tidak bisa membuka halaman atau API aplikasi inti dan portal karyawan;
  aturan per domain di `cloudflare/app/access.ts` (404 untuk akses silang).
- Kode aplikasi inti & karyawan dipisah ke chunk `PrivateRoutes` (lazy) yang tidak dimuat
  di web publik; bundle publik turun dari ~7,2 MB ke ~1,6 MB. Domain internal diberi
  `noindex` dan `robots.txt` Disallow.
- Turnstile: widget produksi, verifikasi token saat booking, serta pemeriksaan `action`
  dan `hostname` pada siteverify.
- Dependensi rentan diperbarui (`protobufjs` 7.6.6, beserta wrangler, vite, undici, ws);
  `npm audit` bersih.
- Dependabot kini juga memantau dependensi Python (`backend/`).
- Kebijakan keamanan (`SECURITY.md`) diperluas: format laporan, target waktu tanggapan,
  _safe harbor_, cakupan, dan praktik keamanan proyek.

## [1.0.0] - 2026-11-30

### Ditambahkan

- Deploy aplikasi lengkap (SPA + Express API) ke Cloudflare Workers pada `myitaru.my.id`,
  `app.myitaru.my.id`, dan `karyawan.myitaru.my.id`.
- Tiga database Cloudflare D1: web publik, app inti, app karyawan.
- Konversi otomatis skema MySQL ke SQLite (`npm run db:convert`).
- Dokumentasi proyek, lisensi MIT, panduan kontribusi, kebijakan keamanan, dan CI.

### Dihapus

- Workflow GitHub Pages bawaan yang tidak sesuai untuk aplikasi Vite.
- Skrip `cf:*` lama yang merujuk konfigurasi wrangler yang tidak ada.

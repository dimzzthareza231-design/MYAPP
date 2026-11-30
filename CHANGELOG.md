# Changelog

Semua perubahan penting dicatat di berkas ini, mengikuti
[Keep a Changelog](https://keepachangelog.com/id/1.1.0/) dan [SemVer](https://semver.org/lang/id/).

## [Unreleased]

### Keamanan (pemisahan domain)

- Web publik (`myitaru.my.id`) tidak lagi bisa membuka halaman atau API aplikasi inti (`app.`) dan karyawan (`karyawan.`); aturan per domain di `cloudflare/app/access.ts` (404 untuk akses silang).
- Kode aplikasi inti & karyawan dipisah ke chunk `PrivateRoutes` (lazy) yang tidak dimuat dan diblokir di web publik; bundle publik turun dari ~7,2 MB ke ~1,6 MB.
- Tombol "Aplikasi Inti SIMK" dihapus dari web publik; domain internal diberi `noindex` dan `robots.txt` Disallow.

### Diperbaiki (cap dokumen)

- Dokumen ber-QR terbitan MYITARU kini memakai cap resmi MYITARU (`MyitaruStamp`) — dokumen rekam medis, resep, kwitansi, SEP, hasil lab, hasil radiologi, etiket, dan surat pesanan — menggantikan klaim "Tersertifikasi Kemenkes RI", "BSrE BSSN", "BSrE Certified", dan "Petugas BPJS Kesehatan". Hasil radiologi kini juga memuat QR verifikasi.

### Diperbaiki (notifikasi palsu)

- Tombol "Simpan konfigurasi" bridging (Anjungan, APAM, Duitku, BPJS EMR, HFIS, Orthanc, BSrE, Vedika, Veronisa, WhatsApp, SatuSehat, VClaim) kini benar-benar menyimpan ke perangkat dan memuat ulang nilai tersimpan.
- Klaim "terkirim/terverifikasi" ke BPJS, SatuSehat, PACS, WhatsApp, BSrE, SIRANAP, KFA yang hanya `setTimeout` diganti notifikasi jujur "mode simulasi".
- Aksi yang hanya menampilkan notifikasi kini benar-benar bekerja: pencarian VClaim & CSSD, unduh PDF kwitansi, salin tautan KIS, telepon & navigasi faskes, cetak label lab, export CSV SIPNAP, ping latensi edge nyata, penyimpanan General Consent, log nilai kritis & laporan suara ke audit trail.

### Diubah

- Model AI utama kini `gemini-3.1-flash-lite` (lalu `gemini-3.5-flash-lite`, `gemini-4-hydrogen`) dengan thinking minimal agar respons cepat; mesin AI memakai timeout 15 dtk per model, anggaran 30 dtk, dan cooldown untuk model yang gagal. Urutan dapat diatur via `GEMINI_MODELS`.

### Ditambahkan

- Persistensi data API ke Cloudflare D1 (`src/server/persistence.ts`): store inti → `myitaru-app-inti`, portal pasien → `myitaru-web-publik`, portal karyawan → `myitaru-app-karyawan` (tabel `app_state`).

- Sistem QR terpadu (`src/utils/qr.ts`): kode verifikasi deterministik dengan checksum, halaman publik `/verify/:code`, dan API `/api/public/verify/:code`.
- QR asli pada kwitansi, hasil lab, etiket obat, tagihan QRIS (simulasi), dan Virtual Account.

### Diperbaiki

- Scanner QR: parser URL/JSON/skema, tanpa pencocokan nama pasien, BarcodeDetector + jsQR diperkecil, pelepasan kamera saat modal ditutup, pesan HTTPS/izin.
- Kode verifikasi acak yang berubah tiap render dan domain verifikasi yang salah.

- Unit test TypeScript (parser rekam medis, tanggal WIB) dan Python (konverter skema).
- Prettier, Dependabot, CODEOWNERS; CI kini menjalankan test.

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

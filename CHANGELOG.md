# Changelog

Semua perubahan penting dicatat di berkas ini, mengikuti
[Keep a Changelog](https://keepachangelog.com/id/1.1.0/) dan [SemVer](https://semver.org/lang/id/).

## [Unreleased]

### Ditambahkan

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

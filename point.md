# Point Diskusi — 2026-12-11

## Audit repo menyeluruh (MYAPP / MYITARU)
- Struktur: 504 file. Frontend React/Vite (src/components 268 file), server.ts Node, backend FastAPI Python, Cloudflare Worker, database sqlite/schemas.
- tsc --noEmit: bersih.
- ESLint: bersih.
- npm test: 91/91 lulus.
- pytest (setelah pip install backend/requirements-dev.txt): 42 lulus.
- `npm run test:py` (unittest) gagal 9 jika dependensi Python belum terpasang (fastapi/alembic/sqlalchemy/httpx) — masalah environment, bukan kode.
- npm audit prod: 2 celah (protobufjs <=7.6.5, 1 high 1 moderate) — fix: `npm audit fix`.
- .env.cloudflare ter-commit tapi hanya nilai publik (VITE_AUTH_MODE, VITE_STORAGE_MODE) — aman.
- 0 TODO/FIXME. File terbesar: src/components/Outpatient.tsx (2848 baris) — kandidat dipecah.
- MCP serena & context-mode gagal konek di sesi ini (serena tidak ada di PATH).

## Lanjutan yang disarankan
1. `npm audit fix` untuk protobufjs.
2. Refactor Outpatient.tsx jadi modul kecil.
3. Pasang serena di environment agar sesuai CLAUDE.md.

## Pembersihan repo (sesi lanjut)
- Dihapus: bun.lock (CI/Docker pakai npm), metadata.json & firebase-blueprint.json (sisa AI Studio, tidak direferensikan).
- .prettierignore: baris bun.lock dihapus.
- Dicek aman: semua file src terpakai, dependensi npm terpakai, database/ dipakai scripts/mysql_to_sqlite.py.
- Dihapus (dikonfirmasi user): vercel.json + script vercel-build:core.
- Catatan: prettier --check gagal di 367 file (sudah ada sebelumnya).

## Label "Generated from google-gemini/aistudio-repository-template"
- Metadata GitHub, bukan file; tidak bisa dihapus via commit/Settings.
- Dipilih: opsi 1 — minta GitHub Support detach template link (repo/riwayat utuh).
- Status: user kirim tiket ke support.github.com (draft pesan ada di chat).

## Preferensi
- Jangan buat PR; cukup commit & push ke branch.

## Perbaikan dokumentasi repo (agar bisa jadi referensi)
- README: struktur direktori diperbaiki (hapus cloudflare/d1-api yg tidak ada; tambah backend/, tests/, docs/).
- README: panduan instalasi 5 langkah (clone, env, dev, verifikasi, build/Docker), deploy Cloudflare 6 langkah (D1, KV, skema, secret, deploy), tabel pemecahan masalah.
- .env.example: semua env var (Node, Gemini, Firebase, SatuSehat, Fonnte, Turnstile, Python, CLOUDFLARE_API_TOKEN) + keterangan.
- upload_assets.py: kirim header Authorization dari CLOUDFLARE_API_TOKEN bila ada.
- Verifikasi: npm run build sukses, prettier README bersih.

## CONTRIBUTING.md dilengkapi
- Daftar isi, setup (fork+upstream, venv), alur kerja = langkah CI, konvensi branch/commit, standar TS/Python, test, perubahan DB (db:convert, Alembic), dokumentasi, checklist PR, keamanan & data pasien, pelaporan bug.

## Keamanan
- SECURITY.md ditulis ulang: format laporan, SLA, safe harbor, cakupan, praktik keamanan (HMAC, PBKDF2, RBAC/MFA, isolasi domain, Turnstile, D1 terpisah), panduan rotasi secret, regulasi.
- npm audit fix: protobufjs 7.6.5->7.6.6 dll; audit 0 celah; tsc/test 91/build OK.
- Dependabot: tambah ekosistem pip (/backend).

## CHANGELOG
- Unreleased disusun ulang per kategori Keep a Changelog (Ditambahkan/Diubah/Diperbaiki/Dihapus/Keamanan), mencakup PR #49-#82 + kerja sesi ini; item yatim (test/CI) dipindah ke Ditambahkan.
- Belum ada git tag; saran: tag v1.0.0 & rilis v1.1.0 nanti.

## Tag v1.0.0
- Dibuat lokal di commit f71e7e7 (#32), tapi push tag ditolak proxy sesi (403, hanya branch claude/* diizinkan).
- Dibatalkan user: tag tidak dibuat (tag lokal dihapus).

## Rencana siap produksi
- Dokumen: docs/rencana-siap-produksi.md (7 fase, ~4-6 bulan sampai pilot).
- Blocker kritis: data blob JSON app_state, 34 modul simulasi, nilai cadangan palsu (noRujukan/SEP/STR/no HP), SatuSehat sandbox hardcode, localStorage, AI tanpa de-identifikasi, tanpa monitoring/backup.

## Konsep 3D
- docs/konsep-3d/index.html: visualisasi three.js interaktif (4 aplikasi, Worker+access.ts, 4 D1 + KV, FastAPI, 8 integrasi), partikel alur data, klik untuk detail, label Indonesia. Link di README bagian Arsitektur.
- Rencana siap produksi: ditunda user ("nanti saja").

## 3D di README
- README bagian Arsitektur: GIF animasi (docs/konsep-3d/konsep-3d.gif, 4,9 MB, 1 putaran 12 dtk), gambar resolusi tinggi (preview.jpg), link interaktif via raw.githack (aktif setelah merge ke main & repo publik).
- index.html: parameter ?speed=N dan rotasi berbasis waktu.

## PR #88 konflik (diperbaiki)
- Repo diganti nama jadi MYITARU-APP; main sudah punya squash #86 (pembersihan awal) -> konflik point.md.
- Merge origin/main ke branch, point.md versi branch dipakai (superset).
- Semua URL repo diganti ke dimzzthareza231-design/MYITARU-APP (README, CONTRIBUTING, SECURITY, CoC, package.json, issue config).
- GIF 3D baru tampil di README main setelah PR #88 di-merge.

## CI gagal di PR #88 (diperbaiki)
- Penyebab: bug zona waktu di src/server/branchRoutes.ts — pasien_baru_hari_ini membandingkan created_at (UTC) dengan tanggal WIB; gagal tiap 00.00-07.00 WIB (test branches.test.ts).
- Fix: konversi created_at ke tanggal WIB (todayJakarta). Lokal: tsc OK, test 91/91, pytest 42, alembic OK, build OK.

## Visual 3D HD (setelah merge PR #88)
- Keluhan user: GIF buram & Gambaran Sistem belum ada gambar 3D.
- Baru: docs/konsep-3d/gambaran-sistem.html (alur bernomor 1-5: Klien -> Router/access.ts -> API Express -> Persistensi -> D1; Aset SPA -> KV; eksternal Gemini/BPJS/SatuSehat/FCM).
- Render deterministik ?capture=1 -> animated WebP HD: arsitektur-3d.webp 1600x900 (7,1 MB), gambaran-sistem.webp 2400x1350 (2 MB); still HD jpg.
- GIF lama & preview.jpg dihapus. README: Gambaran Sistem pakai gambar 3D + penjelasan bernomor, Mermaid di <details>.
- Branch baru: claude/visual-3d-hd-17970103079680 (branch lama tidak bisa di-reset karena force-push ditolak).

## Alur Request 3D
- docs/konsep-3d/alur-request.html: paket request melewati 5 gerbang (normalisasi 301, halaman awal 302, access.ts 404, API D1->Express->D1 200 JSON, aset KV 200 HTML), 5 skenario bergilir, panel aturan menyala sesuai gerbang. Kode status dicek di worker.ts.
- alur-request.webp 2400x1350 (0,9 MB) + alur-request-hd.jpg; README Alur Request: gambar + penjelasan, Mermaid di <details>.
- Branch: claude/alur-request-3d-179701066919043

## Makalah: sitasi kredibel (tidak disimpan di repo, atas permintaan user)
- Makalah TIDAK dimasukkan ke repo/PR. Branch remote claude/makalah-17970114709469 (belum di-merge) masih ada; file lokal dihapus.
- Ditambah 15 sumber jurnal/prosiding terverifikasi DOI via Crossref: Campanella 2016, Menachemi & Collum 2011, Bender & Sartipi 2013, Ayaz 2021, Mandel 2016, Biorn-Hansen 2017, Shi 2016, Ferraiolo 2001, Kawamoto 2005, Sutton 2020, Topol 2019, Singhal 2023, Thirunavukarasu 2023, Kruse 2017, Seh 2020.
- Sitasi dalam teks di Bab I, II (2.1, 2.4, 2.6-2.8, baru 2.9 Keamanan Data & 2.10 Penelitian Terkait + tabel), III 3.6, V. Daftar pustaka 27 entri APA 7.
- Hasil: 27 halaman, file dikirim langsung ke user (docx + pdf).
- Ditambah 2 sumber Indonesia (Crossref, terverifikasi): Izza & Lailiyah 2024 (Media Gizi Kesmas, UNAIR; isi dari abstrak), Puspitaning Ati 2024 (JPKMI ULM). Total 17 jurnal, 29 pustaka, 28 halaman.

## Laporan screenshot aplikasi (11 Des 2026)
- File: Laporan-Screenshot-MYITARU-SIMK.docx/.pdf (48 hlm, 39 gambar, 2 tabel); TIDAK masuk repo, dikirim ke user.
- Isi: BAB I Pendahuluan, II Web Publik, III Aplikasi Pasien, IV Portal Karyawan, V Sistem Inti (7 subbab, 30+ modul), VI Temuan & Penutup.
- Cara ambil: dev server lokal + Playwright, login via kartu RBAC, mode "Modul Rumah Sakit"; modul klinis pakai peran Dokter/Perawat/Lab/Farmasi (Admin dibatasi RBAC).
- Temuan: /modul/operasi error "Maximum update depth exceeded" (perlu diperbaiki); /verify tanpa parameter redirect ke beranda; data masih demo/simulasi.

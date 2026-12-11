# Panduan Kontribusi

Terima kasih telah tertarik berkontribusi pada **MYITARU SIMK**. Panduan ini menjelaskan
cara menyiapkan lingkungan, standar kode, dan alur hingga _pull request_ (PR) diterima.

Dengan berkontribusi, kamu setuju mengikuti [Kode Etik](CODE_OF_CONDUCT.md) dan bahwa
kontribusimu dirilis di bawah [Lisensi MIT](LICENSE).

## Daftar Isi

- [Cara Berkontribusi](#cara-berkontribusi)
- [Menyiapkan Lingkungan](#menyiapkan-lingkungan)
- [Alur Kerja](#alur-kerja)
- [Penamaan Branch & Commit](#penamaan-branch--commit)
- [Standar Kode](#standar-kode)
- [Test](#test)
- [Perubahan Database](#perubahan-database)
- [Dokumentasi](#dokumentasi)
- [Pull Request](#pull-request)
- [Keamanan & Data Pasien](#keamanan--data-pasien)
- [Melaporkan Bug & Usulan Fitur](#melaporkan-bug--usulan-fitur)

## Cara Berkontribusi

- Melaporkan bug atau mengusulkan fitur lewat tab **Issues**.
- Memperbaiki bug, menambah fitur, atau menulis test.
- Memperbaiki dokumentasi (README, komentar kode, `docs/`).
- Meninjau PR orang lain.

Untuk perubahan besar (modul baru, perubahan arsitektur atau skema database), buka issue
terlebih dahulu agar pendekatannya bisa didiskusikan sebelum kamu menulis kode.

## Menyiapkan Lingkungan

Prasyarat: Node.js ≥ 20, Python 3.12, dan Git. Langkah lengkap ada di bagian
[Memulai pada README](README.md#memulai); ringkasnya:

```bash
git clone https://github.com/<username-kamu>/MYITARU-APP.git
cd MYITARU-APP
git remote add upstream https://github.com/dimzzthareza231-design/MYITARU-APP.git
npm ci                      # atau: npm install --legacy-peer-deps
cp .env.example .env        # isi bila perlu; boleh kosong untuk pengembangan dasar
python -m venv .venv && source .venv/bin/activate
python -m pip install -r backend/requirements-dev.txt
npm run dev                 # http://localhost:3000
```

## Alur Kerja

1. _Fork_ repositori, lalu sinkronkan dengan `upstream` sebelum mulai:
   ```bash
   git fetch upstream
   git checkout -b feat/nama-fitur upstream/main
   ```
2. Buat perubahan kecil dan terfokus; satu PR untuk satu tujuan.
3. Jalankan pemeriksaan yang sama dengan CI sebelum push:
   ```bash
   npm run typecheck
   npx eslint .
   npm test
   python -m pytest -q tests
   python -m alembic -c backend/alembic.ini upgrade head
   npm run build
   ```
4. Rapikan file yang kamu ubah dengan Prettier:
   ```bash
   npx prettier --write <file-yang-diubah>
   ```
5. Push ke fork-mu dan buka PR ke `main`.

## Penamaan Branch & Commit

Branch: `<jenis>/<deskripsi-singkat>`, contoh `feat/antrean-igd`, `fix/login-staf`,
`docs/panduan-deploy`.

Commit memakai format [Conventional Commits](https://www.conventionalcommits.org/id/):

| Awalan      | Dipakai untuk                                   |
| ----------- | ----------------------------------------------- |
| `feat:`     | Fitur baru                                      |
| `fix:`      | Perbaikan bug                                   |
| `docs:`     | Dokumentasi saja                                |
| `refactor:` | Perubahan kode tanpa mengubah perilaku          |
| `test:`     | Menambah atau memperbaiki test                  |
| `build:`    | Build, dependensi, Docker                       |
| `ci:`       | Workflow GitHub Actions                         |
| `chore:`    | Pekerjaan rutin lain (pembersihan, konfigurasi) |

Contoh: `fix: tolak sesi staf yang kedaluwarsa`. Tulis deskripsi dalam bentuk perintah,
singkat, dan jelaskan alasannya di badan commit bila perlu.

## Standar Kode

**TypeScript / React (`src/`, `server.ts`, `cloudflare/`)**

- TypeScript `strict`; hindari `any`, gunakan tipe yang jelas.
- Komponen React berupa _function component_ + hooks; state global lewat `src/contexts/`.
- Styling dengan Tailwind CSS; ikuti pola komponen yang sudah ada.
- Logika API bersama ditaruh di `src/server/` agar dipakai Express dan Worker sekaligus.
- Pecah komponen yang sudah sangat besar alih-alih menambah ratusan baris ke dalamnya.

**Python (`backend/`)**

- Ikuti gaya kode yang ada (type hints, Pydantic untuk skema request/response).
- Router baru di `backend/app/routers/` dan didaftarkan di `backend/app/main.py`.
- Jangan mencatat payload, data pasien, atau token di log.

**Umum**

- Konfigurasi dibaca dari environment; tambahkan variabel baru ke `.env.example`
  beserta keterangannya.
- Teks antarmuka dan dokumentasi memakai Bahasa Indonesia.

## Test

| Bagian     | Lokasi            | Perintah                    |
| ---------- | ----------------- | --------------------------- |
| TypeScript | `tests/*.test.ts` | `npm test`                  |
| Python     | `tests/test_*.py` | `python -m pytest -q tests` |

- Setiap perbaikan bug sebaiknya disertai test yang gagal sebelum perbaikan.
- Fitur baru di `src/server/` atau `backend/` wajib punya test.
- Test tidak boleh memanggil layanan eksternal nyata (Gemini, Fonnte, SatuSehat); gunakan
  _mock_ atau _stub_.

## Perubahan Database

- **Skema D1/MySQL**: ubah file di `database/schemas/`, lalu jalankan
  `npm run db:convert` untuk memperbarui `database/sqlite/`. Commit keduanya.
  Pemetaan modul ke database ada di `scripts/d1_groups.py`.
- **Backend Python**: buat migrasi Alembic baru, jangan mengedit migrasi lama:
  ```bash
  python -m alembic -c backend/alembic.ini revision -m "deskripsi perubahan"
  python -m alembic -c backend/alembic.ini upgrade head
  ```

## Dokumentasi

- Perbarui README bila mengubah cara instalasi, skrip, variabel environment, atau deploy.
- Catat perubahan penting untuk pengguna di [CHANGELOG.md](CHANGELOG.md).
- Catatan teknis yang panjang taruh di `docs/`.

## Pull Request

Isi [templat PR](.github/PULL_REQUEST_TEMPLATE.md) dan pastikan:

- [ ] CI hijau (typecheck, test TypeScript & Python, migrasi Alembic, build).
- [ ] Perubahan terfokus dan dijelaskan alasannya.
- [ ] Test ditambahkan atau diperbarui.
- [ ] Dokumentasi dan `.env.example` diperbarui bila perlu.
- [ ] Tangkapan layar disertakan untuk perubahan tampilan.
- [ ] Tidak ada secret atau data pasien asli.

PR akan ditinjau oleh pemilik kode (lihat [CODEOWNERS](.github/CODEOWNERS)). Tanggapi
komentar dengan commit tambahan; jangan _force-push_ setelah review dimulai kecuali diminta.

## Keamanan & Data Pasien

- Jangan pernah meng-commit secret, API key, token, atau file `.env`.
- Gunakan hanya data contoh (dummy); data pasien dan karyawan asli dilarang masuk repositori,
  issue, maupun tangkapan layar.
- Celah keamanan **jangan** dilaporkan lewat issue publik; ikuti [SECURITY.md](SECURITY.md).
- Perubahan yang menyentuh data kesehatan harus memperhatikan Permenkes No. 24 Tahun 2022
  tentang Rekam Medis dan UU Pelindungan Data Pribadi.

## Melaporkan Bug & Usulan Fitur

Gunakan templat di tab **Issues**:

- **Bug**: langkah reproduksi, perilaku yang diharapkan vs yang terjadi, browser/OS, log
  error, dan tangkapan layar (tanpa data pribadi).
- **Fitur**: masalah yang ingin diselesaikan, usulan solusi, dan alternatif yang sudah
  dipertimbangkan.

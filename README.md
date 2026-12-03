<div align="center">

<img src="public/logo-myitaru.png" alt="MYITARU" width="96" />

# MYITARU SIMK

**Sistem Informasi Manajemen Klinik & Rekam Medis Elektronik berbasis AI**

[![CI](https://github.com/dimzzthareza231-design/MYAPP/actions/workflows/ci.yml/badge.svg)](https://github.com/dimzzthareza231-design/MYAPP/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?logo=cloudflare&logoColor=white)

[Web Publik](https://db-publik.myitaru.my.id) · [Aplikasi Pasien](https://db-publik.myitaru.my.id/mobile) · [App Inti](https://db-inti.myitaru.my.id) · [Portal Karyawan](https://db-karyawan.myitaru.my.id)

</div>

---

## Tentang Proyek

MYITARU SIMK adalah platform terpadu untuk **MYITARU** yang menggabungkan
pelayanan pasien, rekam medis elektronik (RME), dan manajemen kepegawaian dalam satu
aplikasi web progresif (PWA). Proyek ini dikembangkan sebagai karya akademik di bidang
rekam medis elektronik dan informatika kesehatan.

### Empat Aplikasi, Satu Platform

| Aplikasi                | Domain                                                                   | Pengguna            | Fitur utama                                                                                        |
| ----------------------- | ------------------------------------------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------------- |
| **Web Publik**          | [db-publik.myitaru.my.id](https://db-publik.myitaru.my.id)               | Pasien & masyarakat | Pendaftaran online, cek antrean, jadwal dokter, app mobile pasien (`/mobile`)                      |
| **Aplikasi Pasien**     | [db-publik.myitaru.my.id/mobile](https://db-publik.myitaru.my.id/mobile) | Pasien terdaftar    | Akun & profil, riwayat/batal/ubah janji temu, tagihan, hasil lab & resume ke WhatsApp              |
| **App Inti (SIMK/RME)** | [db-inti.myitaru.my.id](https://db-inti.myitaru.my.id)                   | Tenaga medis & staf | Pendaftaran, IGD, rawat jalan/inap, kamar operasi, lab, radiologi, farmasi, kasir, BPJS, SatuSehat |
| **Portal Karyawan**     | [db-karyawan.myitaru.my.id](https://db-karyawan.myitaru.my.id)           | Karyawan 34 divisi  | Absensi geofencing, shift, cuti, slip gaji, SBAR, helpdesk                                         |

### Modul Klinis & Integrasi

- **Rekam Medis Elektronik** – SOAP, triase, ICU, rehabilitasi medik, gizi, CSSD
- **Penunjang** – laboratorium, radiologi (Orthanc/PACS), farmasi rawat jalan & inap
- **Integrasi nasional** – BPJS VClaim, Vedika, HFIS, Kemenkes **SatuSehat** (FHIR)
- **Manajemen** – inventori, SDM, keselamatan pasien, CRM, multi-cabang, audit trail
- **AI klinis** – dukungan keputusan klinis & audit klaim berbasis Google Gemini

## Arsitektur

MYITARU SIMK dibangun sebagai **satu aplikasi web progresif (PWA)** yang melayani tiga
aplikasi terpisah: Web Publik, App Inti, dan Portal Karyawan. Semuanya berjalan di
**edge Cloudflare**. Satu Worker (`myitaru-app`) menangani routing per domain, aset
statis, dan API. Data tiap aplikasi disimpan di **database Cloudflare D1 terpisah**,
sehingga data publik, klinis, dan kepegawaian tidak tercampur.

### Gambaran Sistem

```mermaid
flowchart LR
    subgraph Klien
        P[Pasien & Masyarakat]
        S[Tenaga Medis & Staf]
        K[Karyawan]
    end

    subgraph Edge["Cloudflare Edge · Worker myitaru-app"]
        R{{Router Domain<br/>& Kontrol Akses}}
        A[Penyaji Aset SPA]
        X[API Express<br/>nodejs_compat]
        PS[Lapisan Persistensi]
    end

    KV[(Workers KV<br/>build Vite)]
    D1P[(D1<br/>myitaru-web-publik)]
    D1I[(D1<br/>myitaru-app-inti)]
    D1K[(D1<br/>myitaru-app-karyawan)]

    subgraph Eksternal["Layanan Eksternal"]
        G[Google Gemini]
        B[BPJS VClaim]
        SS[Kemenkes SatuSehat]
        F[Firebase Cloud Messaging]
    end

    P -->|db-publik.myitaru.my.id| R
    S -->|db-inti.myitaru.my.id| R
    K -->|db-karyawan.myitaru.my.id| R
    R -->|halaman & /assets| A --> KV
    R -->|/api/*| X --> PS
    PS --> D1P & D1I & D1K
    X --> G & B & SS
    F -.->|push notifikasi| Klien
```

### Alur Request

Setiap request ke Worker diproses berurutan sebagai berikut:

1. **Normalisasi domain:** `www.` dialihkan permanen (301) ke domain utama.
2. **Halaman awal:** akses `/` di domain inti/karyawan dialihkan ke halaman awal
   aplikasinya (`/staff/login` atau `/portal-karyawan`).
3. **Kontrol akses:** path dicocokkan dengan daftar halaman & API yang diizinkan untuk
   domain tersebut ([`cloudflare/app/access.ts`](cloudflare/app/access.ts)). Akses silang dijawab `404`.
4. **API (`/api/*`):** state terbaru dimuat dari D1, request diproses Express, lalu
   perubahan disimpan kembali di latar belakang (`ctx.waitUntil`) tanpa menahan respons.
5. **Aset & halaman:** file statis diambil dari Workers KV. Rute SPA dijawab dengan
   `index.html`, dan aset ber-hash di-cache `immutable` selama satu tahun.

```mermaid
sequenceDiagram
    autonumber
    participant C as Browser / PWA
    participant W as Worker myitaru-app
    participant D as Cloudflare D1
    participant K as Workers KV

    C->>W: GET /api/v1/patients
    W->>W: Validasi domain & path (access.ts)
    W->>D: syncFromDb()
    W->>W: Proses di Express (server.ts)
    W-->>C: 200 JSON
    W-)D: flushToDb() (waitUntil)

    C->>W: GET /portal-karyawan
    W->>K: Ambil index.html
    W-->>C: 200 HTML (no-cache)
```

### Komponen Utama

| Komponen        | Lokasi                                                       | Tanggung jawab                                                            |
| --------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Worker Edge     | [`cloudflare/app/worker.ts`](cloudflare/app/worker.ts)       | Routing domain, redirect, penyajian aset KV, header keamanan & SEO        |
| Kontrol Akses   | [`cloudflare/app/access.ts`](cloudflare/app/access.ts)       | Daftar halaman & API yang diizinkan per domain                            |
| API Server      | [`server.ts`](server.ts)                                     | Endpoint REST pasien, antrean, bed, inventori, BPJS, SatuSehat, AI, audit |
| Python API      | [`backend/app/main.py`](backend/app/main.py)                 | Health checks + validasi sesi staf; login dan API klinis tetap di Express  |
| Persistensi     | [`src/server/persistence.ts`](src/server/persistence.ts)     | Sinkronisasi state API ke tabel `app_state` di tiga database D1           |
| Frontend SPA    | [`src/App.tsx`](src/App.tsx)                                 | Rute publik dan pengalihan per subdomain                                  |
| Rute Privat     | [`src/PrivateRoutes.tsx`](src/PrivateRoutes.tsx)             | Chunk terpisah untuk App Inti & Portal Karyawan (dimuat sesuai kebutuhan) |
| Health-check D1 | [`cloudflare/d1-api/worker.js`](cloudflare/d1-api/worker.js) | API baca-saja untuk memantau status tiap database                         |

### Teknologi

| Lapisan     | Teknologi                                                                   |
| ----------- | --------------------------------------------------------------------------- |
| Frontend    | React 19, React Router, Tailwind CSS 4, Vite 6, PWA (Workbox)               |
| Backend     | Express 4 (runtime saat ini); FastAPI + SQLAlchemy/Alembic untuk migrasi bertahap |
| Database    | Cloudflare D1 (SQLite), 3 database terpisah per aplikasi                    |
| Penyimpanan | Workers KV untuk hasil build frontend                                       |
| AI          | Google Gemini (`@google/genai`) dengan rantai fallback model & timeout      |
| Integrasi   | BPJS VClaim, Kemenkes SatuSehat (FHIR), Orthanc/PACS                        |
| Notifikasi  | Firebase Cloud Messaging                                                    |
| Kualitas    | TypeScript, `node:test`, GitHub Actions CI (typecheck, test, build)         |

### Isolasi Domain & Akses

Tiap aplikasi punya domain sendiri dan hanya bisa membuka halaman & API miliknya.

| Aplikasi        | Domain                                                | Halaman                                          | API                                                                      | Database D1            |
| --------------- | ----------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------ | ---------------------- |
| Web Publik      | `db-publik.myitaru.my.id`, `myitaru.my.id`            | `/`, `/portal`, `/mobile`, `/verify`             | `/api/public`, `/api/patient`                                            | `myitaru-web-publik`   |
| App Inti        | `db-inti.myitaru.my.id`, `app.myitaru.my.id`          | `/staff`, `/dashboard`, `/modul`, `/verify`      | `/api/v1`, `/api/ai`, `/api/satusehat`, `/api/vclaim`, `/api/cloudflare` | `myitaru-app-inti`     |
| Portal Karyawan | `db-karyawan.myitaru.my.id`, `karyawan.myitaru.my.id` | `/portal-karyawan`, `/app-karyawan`, `/karyawan` | `/api/gateway`                                                           | `myitaru-app-karyawan` |

### Prinsip Keamanan

- **Pertahanan berlapis:** pembatasan akses diterapkan di Worker (sisi server) dan di
  router React (sisi klien), sehingga cache service worker tidak bisa melewatinya.
- **Kode privat tidak dikirim ke publik:** chunk `PrivateRoutes-*.js` diblokir di domain
  publik dan tidak ikut di-precache oleh service worker.
- **Domain internal tidak diindeks:** domain inti & karyawan mengirim
  `X-Robots-Tag: noindex, nofollow` dan `robots.txt` yang menolak semua crawler.
- **Rahasia di luar repositori:** kunci API dipasang lewat `wrangler secret put`.
  Health-check D1 hanya baca-saja dan tidak menerima SQL bebas.

## Struktur Direktori

```
.
├── src/                    # Frontend React (komponen, context, hooks, layout)
│   └── server/             # Layanan backend (portal pasien, gateway karyawan, AI)
├── server.ts               # Entry Express API
├── cloudflare/
│   ├── app/                # Worker aplikasi utama (SPA + API) & wrangler.toml
│   └── d1-api/             # Worker health-check database D1
├── database/
│   ├── schemas/            # Skema asli (MySQL)
│   └── sqlite/             # Skema hasil konversi untuk D1 (SQLite)
├── scripts/                # Utilitas build, konversi skema, hooks
└── public/                 # Aset statis & ikon PWA
```

## Memulai

### Prasyarat

- Node.js **≥ 20** dan npm
- Python 3 (untuk skrip konversi skema & upload aset)
- Akun Cloudflare (untuk deploy)

### Instalasi & Menjalankan Lokal

```bash
git clone https://github.com/dimzzthareza231-design/MYAPP.git
cd MYAPP
npm install --legacy-peer-deps
cp .env.example .env    # isi GEMINI_API_KEY dsb.
npm run dev             # http://localhost:3000
```

### Backend Python (fondasi migrasi)

Backend Express tetap melayani login staf, Firebase/Firestore, penegakan RBAC, dan
semua API klinis. FastAPI menyediakan `GET /api/staff/session` untuk memvalidasi sesi
HMAC `stf` yang diterbitkan Express; set `STAFF_SESSION_SECRET` yang sama (minimal 16
karakter) pada kedua layanan. Login, sumber akun, dan override izin masih dikelola
Express. Endpoint Python berdiri sendiri secara default; hanya proxy dev opt-in
yang dapat mengarahkan trafik AI dari Express ke FastAPI.

Modul `backend/app/auth.py` juga menyediakan verifikasi hash PBKDF2 dan evaluator
RBAC reusable. Jangan arahkan login atau trafik klinis ke Python API sampai sumber
identitas, persistensi, dan jalur routing dimigrasikan serta diuji.

```bash
python -m pip install -r backend/requirements.txt
python -m alembic -c backend/alembic.ini upgrade head
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8001 --no-access-log
```

Tanpa `DATABASE_URL`, layanan memakai SQLite lokal di `backend/data/myitaru.sqlite3`.
Konfigurasi opsional dibaca dari environment: `LOG_LEVEL` (default `INFO`) dan
`CORS_ORIGINS` sebagai JSON array origin yang diizinkan, misalnya
`["http://localhost:3000"]`. Secara default tidak ada origin lintas domain yang
diizinkan. Request log hanya memuat method, pola route, status, dan durasi; payload,
identifier pada URL, dan query string tidak dicatat.

### AI Engine Python (uji berdampingan, belum cutover)

FastAPI kini menyediakan 12 route `POST /api/ai/*`: `health-updates-sync`,
`analyze`, `clinical-decision-support`, `grounded-search`, `maps-grounding`,
`transcribe`, `copilot`, `bpjs-audit`, `radiology-analyze`, `drug-interaction`,
`document-completeness`, dan `clinical-summary`. Route memerlukan token staf
Express yang valid (`X-Staff-Token`) dan membatasi akses viewer. Pembatasan
modul BPJS/radiologi memakai role bawaan aplikasi dan membaca
`app_state.name = inti.rolePermissions` bila tabel itu tersedia di database yang
sama dengan `DATABASE_URL`; format Map D1 (`[[roleId, [modules...]]]`) didukung.
Worker D1 jarak jauh tidak dibaca langsung, dan Express lokal tanpa binding D1
tidak menyimpan override, jadi jangan anggap penyimpanan itu otomatis dibagi
antara proses.

Atur `GEMINI_API_KEY` di environment atau `.env` untuk mengaktifkan Google GenAI.
Urutan model, batas waktu tiap model, dan anggaran keseluruhan dapat diatur dengan
`GEMINI_MODELS` (daftar dipisahkan koma), `GEMINI_TIMEOUT_MS` (default 15000),
dan `GEMINI_TOTAL_BUDGET_MS` (default 30000); cooldown model sementara adalah
60 detik. Urutan default adalah `gemini-3.1-flash-lite`,
`gemini-3.5-flash-lite`, lalu `gemini-4-hydrogen`. Tanpa key atau jika model
gagal, endpoint AI mengembalikan error 503 alih-alih mengarang transkrip/temuan
klinis. `document-completeness` memiliki fallback deterministik yang ditandai
`fallback: true`; `health-updates-sync`
tetap data simulasi dan mengembalikan `syncedViaAI: false`.

`radiology-analyze` mempertahankan field metadata Express dan menerima tambahan
`imageBase64` (base64 mentah tanpa prefix data URL) serta MIME `image/jpeg`,
`image/png`, atau `image/webp`; ukuran citra maksimum 32 MiB (JSON maksimum
50 MiB di Express). UI hanya mengirim data URL citra jika ada pada
`sample_image_url`. Data PACS demo saat ini tidak memuat citra, sehingga backend
menolak analisis tanpa citra dan UI menampilkan error, bukan temuan palsu. Semua
route Python tetap berdampingan dengan Express. Cloudflare Worker meneruskan
`/api/ai/*` dan `/api/staff/*` hanya jika `PYTHON_API_ORIGIN` menunjuk ke origin
HTTPS FastAPI; tanpa konfigurasi itu Express/D1 tetap menjadi fallback.
Panggilan API lama yang masih dilayani Express menggunakan keputusan auth/RBAC
FastAPI ketika routing Python diaktifkan. Detail ETL dan langkah aktivasi aman
ada di [`docs/backend-auth-phase-1.md`](docs/backend-auth-phase-1.md).

Untuk pengujian lokal, jalankan FastAPI langsung pada `127.0.0.1:8000` dan
gunakan suite backend Python; Express tidak lagi menyertakan proxy AI loopback.
`PYTHON_API_ORIGIN` tidak menerima origin HTTP lokal dan sebaiknya hanya diatur
setelah database akun/RBAC diimpor serta diverifikasi.

### Patient registry Python (pilot terisolasi)

Pilot registry Python memakai schema `pasien` dan `janji_temu` yang sudah ada,
ditambah ID pasien serta constraint unik NIK dan nomor antrean. Jalur ini hanya
tersedia di namespace baru `/api/python/registry/*`; tidak mengganti atau
meneruskan trafik UI lama pada `/api/v1/patients` dan `/api/v1/appointments`.
Pendaftaran pasien dan pembuatan janji membutuhkan sesi staf valid serta izin
modul `pendaftaran`; role viewer tetap read-only. Check-in, portal pasien, data
klinis, dan routing Express tetap tidak berubah.

Jalankan pilot hanya dengan database baru khusus pengembangan dan data sintetis.
Tidak ada import/backfill dari store Express atau Cloudflare D1 dan tidak ada
dual-write; jangan arahkan `DATABASE_URL` ke database produksi atau menganggap
data pilot sebagai data operasional. Bila database target memiliki NIK atau
nomor antrean duplikat, migrasi constraint berhenti dan harus ditinjau sebelum
dipakai.

```powershell
# Gunakan file DB terpisah untuk pilot
$env:APP_ENV = "development"
$env:REGISTRY_PYTHON_PILOT = "true"
$env:DATABASE_URL = "sqlite:///backend/data/registry-pilot.sqlite3"
python -m alembic -c backend/alembic.ini upgrade head
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --no-access-log

# Di terminal kedua, aktifkan proxy dev untuk namespace pilot saja
$env:REGISTRY_PYTHON_PROXY = "true"
$env:REGISTRY_PYTHON_BASE_URL = "http://127.0.0.1:8000"
npm run dev
```

Proxy opt-in hanya meneruskan `GET`/`POST` di `/api/python/registry/*` ke
loopback, meneruskan `X-Staff-Token`, dan menolak mode production/target nonlokal.
FastAPI juga menyembunyikan route kecuali `REGISTRY_PYTHON_PILOT=true` dan menolak
startup bila `APP_ENV` atau `NODE_ENV` bernilai `production`.
Tanpa flag, semua endpoint lama tetap dilayani Express. Untuk rollback, hentikan
FastAPI atau hapus `REGISTRY_PYTHON_PROXY`; pilot DB tidak disentuh Express dan
bisa dipertahankan atau dihapus setelah ditinjau manual.

Express tetap dijalankan pada port 3000 dan Python API pada port 8001 secara default;
contoh proxy lokal di atas memakai port 8000.
Untuk menjalankan Python API dalam container secara terpisah dari Express:

```bash
docker build -f backend/Dockerfile -t myitaru-python-api .
docker run --rm -v myitaru-python-data:/data \
  -e DATABASE_URL=sqlite:////data/myitaru.sqlite3 \
  myitaru-python-api python -m alembic -c backend/alembic.ini upgrade head
docker run --rm -p 8001:8000 -v myitaru-python-data:/data \
  -e DATABASE_URL=sqlite:////data/myitaru.sqlite3 \
  -e STAFF_SESSION_SECRET="$STAFF_SESSION_SECRET" \
  -e 'CORS_ORIGINS=["http://localhost:3000"]' \
  myitaru-python-api
```

`Dockerfile` di root tetap membangun Express. Container Python menggunakan volume
database terpisah; jangan menganggap database ini tersinkron atau mengalihkan trafik
klinis sebelum strategi satu-writer dan migrasi data diselesaikan.
Untuk deployment PostgreSQL multi-user, arahkan `DATABASE_URL` ke URL
`postgresql+psycopg://...`. Migrasi pertama membuat tabel `pasien` dan `janji_temu`
yang mengikuti kolom registry pasien saat ini; migrasi ini tidak memindahkan data.
Health/liveness: `http://127.0.0.1:8001/healthz`; readiness database:
`http://127.0.0.1:8001/readyz`. Endpoint introspeksi sesi:
`http://127.0.0.1:8001/api/staff/session` (header `X-Staff-Token`). Jangan arahkan
trafik klinis ke layanan baru sampai autentikasi, migrasi data, dan endpoint modul
terkait sudah diuji.

### Skrip yang Tersedia

| Perintah                | Fungsi                                                  |
| ----------------------- | ------------------------------------------------------- |
| `npm run dev`           | Server pengembangan (Express + Vite HMR)                |
| `npm run build`         | Build produksi frontend & server Node                   |
| `npm run typecheck`     | Pemeriksaan tipe TypeScript                             |
| `npm test`              | Unit test TypeScript (node:test)                        |
| `npm run test:py`       | Unit test Python (unittest discovery)                   |
| `npm run format`        | Merapikan kode dengan Prettier                          |
| `npm run db:convert`    | Konversi `database/schemas` (MySQL) → `database/sqlite` |
| `npm run cf:app:dev`    | Menjalankan Worker secara lokal                         |
| `npm run cf:app:deploy` | Build, upload aset ke KV, dan deploy Worker             |

## Deploy ke Cloudflare

```bash
npm run cf:app:deploy
```

Worker `myitaru-app` melayani `db-publik`, `db-inti`, dan `db-karyawan.myitaru.my.id`
(serta domain lama `myitaru.my.id`, `app.`, dan `karyawan.`). Secret server (mis. `GEMINI_API_KEY`) dipasang dengan
`wrangler secret put` — jangan pernah disimpan di repositori.

### Database

| Database D1            | Isi modul                                                 | Tabel |
| ---------------------- | --------------------------------------------------------- | ----- |
| `myitaru-web-publik`   | portal, telemedicine, CRM                                 | 27    |
| `myitaru-app-inti`     | auth, RME, ICU, OK, inventori, SatuSehat, dll. (15 modul) | 136   |
| `myitaru-app-karyawan` | SDM                                                       | 12    |
| `myitaru-app-pasien`   | pasien, janji temu, tagihan (tabel terstruktur)           | 3     |

Data API (pasien, janji temu, bed, inventori, dokumen, audit, portal pasien, dan portal
karyawan termasuk sesi login) disimpan ke tabel `app_state` di ketiga database melalui
[`src/server/persistence.ts`](src/server/persistence.ts): Worker memuat data terbaru dari D1
sebelum tiap request API dan menyimpan perubahan setelahnya, sehingga data tidak hilang saat
Worker restart. Saat `npm run dev` lokal (tanpa D1) data tetap di memori.

Pemetaan modul ke database diatur di [`scripts/d1_groups.py`](scripts/d1_groups.py).

## Kontribusi

Kontribusi sangat diterima. Baca [CONTRIBUTING.md](CONTRIBUTING.md) dan
[Kode Etik](CODE_OF_CONDUCT.md) sebelum membuka _pull request_. Laporkan celah keamanan
sesuai [SECURITY.md](SECURITY.md).

## Penulis

**Dimas Pangestu Putra Alifia**
Program Studi Rekam Medis Elektronik dan Informatika Kesehatan
Institut Tarumanagara

## Lisensi

Dirilis di bawah [Lisensi MIT](LICENSE) © 2026 Dimas Pangestu Putra Alifia.

> **Catatan:** Data pasien dan karyawan di repositori ini adalah data contoh (dummy).
> Penggunaan pada fasilitas kesehatan nyata wajib mematuhi regulasi rekam medis
> (Permenkes No. 24 Tahun 2022) dan UU Pelindungan Data Pribadi.

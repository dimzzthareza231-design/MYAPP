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
Express. Endpoint Python berdiri sendiri dan belum menerima trafik dari frontend,
Worker, atau Express.

Modul `backend/app/auth.py` juga menyediakan verifikasi hash PBKDF2 dan evaluator
RBAC reusable. Jangan arahkan login atau trafik klinis ke Python API sampai sumber
identitas, persistensi, dan jalur routing dimigrasikan serta diuji.

```bash
python -m pip install -r backend/requirements.txt
python -m alembic -c backend/alembic.ini upgrade head
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8001
```

Tanpa `DATABASE_URL`, layanan memakai SQLite lokal di `backend/data/myitaru.sqlite3`.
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
| `npm run test:py`       | Unit test konverter skema (Python)                      |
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

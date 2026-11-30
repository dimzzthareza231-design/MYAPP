<div align="center">

<img src="public/logo-myitaru.png" alt="MYITARU" width="96" />

# MYITARU SIMK

**Sistem Informasi Manajemen Klinik & Rekam Medis Elektronik berbasis AI**

[![CI](https://github.com/dimzzthareza231-design/MYAPP/actions/workflows/ci.yml/badge.svg)](https://github.com/dimzzthareza231-design/MYAPP/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?logo=cloudflare&logoColor=white)

[Web Publik](https://db-publik.myitaru.my.id) · [App Inti](https://db-inti.myitaru.my.id) · [Portal Karyawan](https://db-karyawan.myitaru.my.id)

</div>

---

## Tentang Proyek

MYITARU SIMK adalah platform terpadu untuk **MYITARU** yang menggabungkan
pelayanan pasien, rekam medis elektronik (RME), dan manajemen kepegawaian dalam satu
aplikasi web progresif (PWA). Proyek ini dikembangkan sebagai karya akademik di bidang
rekam medis elektronik dan informatika kesehatan.

### Tiga Aplikasi, Satu Platform

| Aplikasi                | Domain                                                         | Pengguna            | Fitur utama                                                                                        |
| ----------------------- | -------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------- |
| **Web Publik**          | [db-publik.myitaru.my.id](https://db-publik.myitaru.my.id)     | Pasien & masyarakat | Pendaftaran online, cek antrean, jadwal dokter, app mobile pasien (`/mobile`)                      |
| **App Inti (SIMK/RME)** | [db-inti.myitaru.my.id](https://db-inti.myitaru.my.id)         | Tenaga medis & staf | Pendaftaran, IGD, rawat jalan/inap, kamar operasi, lab, radiologi, farmasi, kasir, BPJS, SatuSehat |
| **Portal Karyawan**     | [db-karyawan.myitaru.my.id](https://db-karyawan.myitaru.my.id) | Karyawan 34 divisi  | Absensi geofencing, shift, cuti, slip gaji, SBAR, helpdesk                                         |

### Modul Klinis & Integrasi

- **Rekam Medis Elektronik** – SOAP, triase, ICU, rehabilitasi medik, gizi, CSSD
- **Penunjang** – laboratorium, radiologi (Orthanc/PACS), farmasi rawat jalan & inap
- **Integrasi nasional** – BPJS VClaim, Vedika, HFIS, Kemenkes **SatuSehat** (FHIR)
- **Manajemen** – inventori, SDM, keselamatan pasien, CRM, multi-cabang, audit trail
- **AI klinis** – dukungan keputusan klinis & audit klaim berbasis Google Gemini

## Arsitektur

```mermaid
flowchart LR
    U[Browser / PWA] --> W[Cloudflare Worker<br/>myitaru-app]
    W -->|/assets, halaman SPA| KV[(Workers KV<br/>build Vite)]
    W -->|/api/*| E[Express API<br/>server.ts]
    E --> AI[Google Gemini]
    D1A[(D1 web-publik)] --- H1[db-publik.myitaru.my.id]
    D1B[(D1 app-inti)] --- H2[db-inti.myitaru.my.id]
    D1C[(D1 app-karyawan)] --- H3[db-karyawan.myitaru.my.id]
```

| Lapisan    | Teknologi                                                                   |
| ---------- | --------------------------------------------------------------------------- |
| Frontend   | React 19, React Router, Tailwind CSS 4, Vite 6, PWA (Workbox)               |
| Backend    | Express 4 (Node.js ≥ 20) dijalankan di Cloudflare Workers (`nodejs_compat`) |
| Database   | Cloudflare D1 (SQLite) — 3 database terpisah per aplikasi                   |
| AI         | Google Gemini (`@google/genai`)                                             |
| Notifikasi | Firebase Cloud Messaging                                                    |

### Pemisahan Akses Domain

| Domain                   | Halaman                                          | API                                                                      |
| ------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------ |
| `myitaru.my.id`          | `/`, `/portal`, `/mobile`, `/verify`             | `/api/public`, `/api/patient`                                            |
| `app.myitaru.my.id`      | `/staff`, `/dashboard`, `/modul`, `/verify`      | `/api/v1`, `/api/ai`, `/api/satusehat`, `/api/vclaim`, `/api/cloudflare` |
| `karyawan.myitaru.my.id` | `/portal-karyawan`, `/app-karyawan`, `/karyawan` | `/api/gateway`                                                           |

Akses silang antar domain dijawab 404 oleh Worker ([`cloudflare/app/access.ts`](cloudflare/app/access.ts)).
Kode aplikasi inti & karyawan berada di chunk terpisah (`src/PrivateRoutes.tsx`) yang tidak dimuat di web publik.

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

Worker `myitaru-app` melayani `myitaru.my.id`, `app.myitaru.my.id`, dan
`karyawan.myitaru.my.id`. Secret server (mis. `GEMINI_API_KEY`) dipasang dengan
`wrangler secret put` — jangan pernah disimpan di repositori.

### Database

| Database D1            | Isi modul                                                 | Tabel |
| ---------------------- | --------------------------------------------------------- | ----- |
| `myitaru-web-publik`   | portal, telemedicine, CRM                                 | 27    |
| `myitaru-app-inti`     | auth, RME, ICU, OK, inventori, SatuSehat, dll. (15 modul) | 136   |
| `myitaru-app-karyawan` | SDM                                                       | 12    |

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

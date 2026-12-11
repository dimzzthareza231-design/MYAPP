# Rencana Siap Produksi MYITARU SIMK

Tujuan: aplikasi aman dipakai rumah sakit dan klinik sungguhan dengan data pasien asli.
Disusun dari audit repositori pada 2026-12-11.

## Ringkasan Kondisi Saat Ini

| Area                         | Kondisi                                                                                                                                                     | Risiko     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Penyimpanan data             | Semua data API disimpan sebagai **satu blob JSON per store** di tabel `app_state` D1, dimuat & ditulis ulang tiap request                                   | **Kritis** |
| Integrasi BPJS/PACS/BSrE dll | 34 komponen masih **mode simulasi**                                                                                                                         | **Kritis** |
| Nilai cadangan palsu         | Kode memakai nilai bawaan seperti `noRujukan '0112U0010326P000012'`, `'SEP-ELEKTRONIK-TERDAFTAR'`, `STR-3171-100991`, no HP `081200000000` bila data kosong | **Kritis** |
| SatuSehat                    | URL sandbox di-hardcode (`api-satusehat-stg`)                                                                                                               | Tinggi     |
| Data di browser              | ±267 pemakaian `localStorage`; sebagian kemungkinan menyimpan data pasien di perangkat                                                                      | Tinggi     |
| AI (Gemini)                  | Data klinis dikirim ke Google tanpa de-identifikasi/persetujuan yang terdokumentasi                                                                         | Tinggi     |
| Dua backend                  | Express (produksi) + FastAPI (migrasi setengah jalan)                                                                                                       | Sedang     |
| Observabilitas               | Tidak ada error tracking, alerting, atau log terpusat                                                                                                       | Tinggi     |
| Backup & DR                  | Tidak ada prosedur backup/restore yang teruji                                                                                                               | Tinggi     |
| Test                         | 91 test TS + 42 test Python untuk ±263 komponen; tanpa test E2E                                                                                             | Sedang     |
| Kualitas kode                | Komponen raksasa (mis. `Outpatient.tsx` 2.848 baris), 367 file belum rapi Prettier                                                                          | Rendah     |
| Yang sudah baik              | Isolasi domain, RBAC server-side, sesi HMAC, PBKDF2, Turnstile, CodeQL, Dependabot, CI, audit npm bersih                                                    | –          |

## Fase 0 — Keputusan Dasar (1–2 minggu)

1. **Pilih satu backend utama.** Rekomendasi: selesaikan migrasi ke FastAPI + PostgreSQL,
   atau tetap Express + D1 relasional. Jangan memelihara dua backend di produksi.
2. **Tentukan lokasi data.** Cloudflare D1 tidak punya region Indonesia. Untuk RS/klinik,
   pertimbangkan PostgreSQL terkelola di region Jakarta (atau server on-premise RS) dan
   konsultasikan dengan pihak hukum (PP 71/2019, UU PDP 27/2022).
3. **Tentukan model penerapan:** SaaS multi-tenant (satu instalasi banyak faskes) atau
   satu instalasi per faskes. Ini memengaruhi skema database dan isolasi data.
4. **Tetapkan cakupan MVP produksi**: modul yang benar-benar dipakai di hari pertama
   (mis. pendaftaran, rawat jalan, RME, farmasi, kasir, BPJS, SatuSehat). Modul lain
   disembunyikan dengan _feature flag_ sampai siap.

## Fase 1 — Fondasi Data (4–6 minggu) — **wajib sebelum data asli**

1. Ganti blob JSON `app_state` dengan **tabel relasional** (pasien, kunjungan, SOAP,
   resep, tagihan, dll.) memakai skema di `database/` atau model Alembic.
2. Tambahkan transaksi, _foreign key_, indeks, dan kontrol konkurensi per baris
   (bukan menulis ulang seluruh store).
3. **Audit trail** permanen di tabel terpisah: siapa, kapan, apa, nilai lama/baru —
   append-only, tidak bisa dihapus dari aplikasi.
4. **Retensi rekam medis** minimal 25 tahun (Permenkes 24/2022): kebijakan arsip,
   tidak ada _hard delete_ untuk data klinis.
5. Skrip migrasi data dari `app_state` ke tabel baru + verifikasi jumlah & checksum.
6. Hapus semua **nilai cadangan palsu**; data wajib kosong harus memunculkan error
   validasi, bukan nomor buatan.

## Fase 2 — Keamanan & Privasi (3–4 minggu, paralel dengan Fase 1)

1. **Autentikasi**: MFA wajib untuk semua staf klinis & admin, kebijakan kata sandi,
   penguncian akun, masa berlaku sesi, logout paksa, manajemen perangkat.
2. **Otorisasi**: tinjau ulang matriks RBAC per modul; prinsip _least privilege_;
   akses _break-the-glass_ darurat yang tercatat.
3. **Data di browser**: audit semua `localStorage`; data pasien tidak boleh disimpan
   di perangkat. Simpan hanya preferensi UI.
4. **Enkripsi**: TLS di semua jalur; enkripsi kolom sensitif (NIK, diagnosis tertentu)
   bila memakai database sendiri; kelola kunci dengan aman.
5. **Header keamanan**: header yang sudah ada di `server.ts` (CSP, HSTS, `X-Frame-Options`) diperketat dan dipastikan aktif juga pada respons Worker.
6. **AI & privasi**: de-identifikasi sebelum dikirim ke Gemini, persetujuan pasien,
   perjanjian pemrosesan data dengan penyedia, opsi menonaktifkan AI per faskes.
   Output AI selalu berlabel "saran" dan butuh persetujuan dokter (sudah ada di AI scribe).
7. **Pengujian keamanan**: penetration test oleh pihak ketiga sebelum go-live.
8. **Rotasi secret** dan pemisahan secret per lingkungan (dev, staging, produksi).

## Fase 3 — Integrasi Nyata (4–8 minggu, tergantung persetujuan pihak luar)

| Integrasi                         | Yang dibutuhkan                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **SatuSehat**                     | Registrasi faskes, kredensial produksi, URL produksi via env (bukan hardcode), uji FHIR resource wajib (Encounter, Condition, Observation, dll.) |
| **BPJS VClaim / Antrean / iCare** | Cons-ID & secret dari BPJS per faskes, uji bridging di lingkungan development BPJS, sertifikasi                                                  |
| **E-sign (BSrE/PSrE)**            | Kerja sama dengan penyelenggara sertifikat elektronik untuk tanda tangan dokumen medis                                                           |
| **PACS (Orthanc)**                | Server PACS faskes, DICOM, akses jaringan aman                                                                                                   |
| **WhatsApp**                      | Akun WhatsApp Business resmi; persetujuan pasien untuk notifikasi                                                                                |
| **Pembayaran**                    | Kredensial produksi payment gateway (QRIS/VA)                                                                                                    |

Hapus label "mode simulasi" hanya setelah integrasi lulus uji end-to-end. Sampai saat
itu, modul simulasi harus dinonaktifkan di produksi.

## Fase 4 — Kualitas & Pengujian (berjalan terus, target sebelum go-live)

1. **Test E2E** (Playwright) untuk alur kritis: pendaftaran → triase → pemeriksaan →
   resep → farmasi → kasir → klaim BPJS.
2. Test unit/integrasi untuk semua endpoint API dan aturan RBAC.
3. **Uji beban**: jumlah pengguna serentak sesuai ukuran RS (mis. 200 staf, 1.000
   pasien/hari).
4. Pecah komponen raksasa (`Outpatient.tsx`, dll.) dan rapikan kode dengan Prettier.
5. **UAT** bersama dokter, perawat, petugas rekam medis, farmasi, dan kasir di faskes
   pilot.

## Fase 5 — Operasional (2–3 minggu)

1. **Lingkungan terpisah**: development, staging (data dummy), produksi.
2. **Observabilitas**: error tracking (mis. Sentry), log terpusat, metrik, uptime
   monitor, alert ke tim jaga.
3. **Backup & DR**: backup otomatis harian + _point-in-time recovery_, salinan di lokasi
   berbeda, **uji restore** berkala; target RPO ≤ 1 jam, RTO ≤ 4 jam.
4. **Mode gangguan**: prosedur manual (formulir kertas) saat sistem/internet mati dan
   cara memasukkan kembali datanya.
5. **Rilis**: versi bertag, catatan rilis, deploy bertahap, rollback cepat, jendela
   pemeliharaan.
6. **Dukungan**: helpdesk, SLA, runbook insiden, prosedur pelaporan kebocoran data
   (UU PDP: notifikasi maksimal 3×24 jam).

## Fase 6 — Kepatuhan & Legal (paralel, mulai dari Fase 0)

- **Permenkes 24/2022 Rekam Medis**: RME wajib, integrasi SatuSehat, kerahasiaan,
  retensi, hak akses pasien atas ringkasan rekam medis.
- **UU 27/2022 Pelindungan Data Pribadi**: dasar pemrosesan, persetujuan, hak subjek
  data, DPIA, penunjukan pejabat PDP bila diwajibkan.
- **Pendaftaran PSE** (Penyelenggara Sistem Elektronik) di Komdigi.
- Kebijakan privasi, syarat layanan, dan perjanjian kerja sama/pemrosesan data dengan
  setiap faskes.
- Opsional tapi dianjurkan: ISO/IEC 27001 untuk manajemen keamanan informasi.

## Fase 7 — Pilot & Go-Live

1. Pilot di **1 klinik** dengan modul terbatas, berjalan paralel dengan sistem lama
   2–4 minggu.
2. Pelatihan pengguna dan dokumen panduan per peran.
3. Migrasi data pasien lama dengan validasi.
4. Evaluasi, perbaikan, lalu perluasan ke RS/klinik berikutnya.

## Urutan Prioritas Singkat

1. Hapus nilai cadangan palsu & nonaktifkan modul simulasi di produksi.
2. Database relasional + audit trail + backup teruji.
3. Audit `localStorage` dan privasi AI.
4. Integrasi SatuSehat & BPJS produksi.
5. Observabilitas, staging, E2E test.
6. Pentest, kepatuhan legal, pilot.

Perkiraan total: **4–6 bulan** untuk satu tim kecil (2–4 developer) sampai pilot
pertama, di luar waktu tunggu persetujuan BPJS/SatuSehat/PSE.

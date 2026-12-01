# Perkembangan MYITARU SIMK

> Status per 2026-12-01 · main @ `7ac0813` (#64) + P1 (#65) + P2 · test 74 lulus (17 file) · semua fitur di bawah sudah live.
> Kirim file ini lagi ke sesi baru lalu pakai prompt di bagian **Lanjutkan** di paling bawah.

## 1. URL live & peta domain

| Host | Isi | Worker |
|---|---|---|
| myitaru.my.id, www., db-publik. | Web publik + aplikasi pasien (`/mobile`) | `myitaru-app` |
| app., db-inti. | Aplikasi inti (staf) | `myitaru-app` |
| karyawan., db-karyawan. | Portal karyawan | `myitaru-app` |
| inti., pub. | Cek kesehatan D1 (JSON) | worker d1-api |

Akses per host diatur di `cloudflare/app/access.ts` (`siteOf`, `isAllowed`). Redirect `/` per host diatur di `src/App.tsx` (`HOST_HOME`) dan `cloudflare/app/worker.ts` (`HOME`).

## 2. Arsitektur singkat
- Worker `cloudflare/app/worker.ts`: Express lewat `httpServerHandler` (`cloudflare:node`, `nodejs_compat`). Aset statis disimpan di KV `ASSETS_KV`. Cron jalan tiap 10 menit (`*/10 * * * *`) dan memanggil `runDueReminders`.
- Database D1:
  - DB_INTI `979a2381-…`
  - DB_PUBLIK `802caae0-…`
  - DB_KARYAWAN `d25411c6-…`
  - DB_PASIEN `myitaru-app-pasien` `9c938b16-1857-4e58-92f7-f9bf50ab8d41`
- Data state disimpan lewat `persistArray`/`persistMap` ke tabel `app_state`. `src/server/patientRegistry.ts` lalu mencerminkannya ke tabel terstruktur `pasien`, `janji_temu`, `tagihan`, `pre_visit_brief`, `checkpoint` dan `laporan_pemulihan`. Hanya baris yang berubah yang ditulis (dicek lewat `row_hash`); kolom baru masuk lewat `PATIENT_MIGRATIONS`.
- Secret worker (hanya nama, nilainya di Cloudflare): `CHECKIN_QR_SECRET`, `CLOUDFLARE_TURNSTILE_SECRET_KEY`, `FONNTE_TOKEN`, `GEMINI_API_KEY`, `STAFF_SESSION_SECRET`.
- Auth staf:
  - Token HMAC dikirim di header `X-Staff-Token`.
  - Password di-hash dengan PBKDF2 100k.
  - Akun awal ada di `src/server/staffSeed.ts`.
  - Firebase ID token diverifikasi lewat JWKS, lalu role diambil dari Firestore.
  - Interceptor frontend: `src/lib/staffSession.ts`.
- AI: Gemini dipanggil lewat `executeResilientGemini`. Kalau Gemini gagal, sistem jatuh ke logika deterministik. Red flag dan cek keamanan resep pakai aturan tetap, bukan AI.
- Human-in-the-loop: modul `checkpoint` di `src/server/intakeRoutes.ts` (`registerCheckpointType`, `addCheckpoint`, `listCheckpoints`).

## 3. Deploy
```bash
rm -rf dist && npx vite build && (cd cloudflare/app && python3 upload_assets.py && CLOUDFLARE_API_TOKEN=dummy-token-0000000000000000000000000000 npx wrangler deploy)
```
Auth ke api.cloudflare.com disuntik oleh proxy sesi, jadi token dummy sudah cukup. Cek sebelum deploy: `npm test`, `npx tsc --noEmit`. CI menjalankan "Typecheck, test & build".

## 4. Riwayat PR (semua sudah merge)
| PR | Isi |
|---|---|
| #48 | Pisah web publik dari app inti & karyawan |
| #49 | Redirect `/` ke app karyawan/inti sesuai subdomain |
| #50 | Tiap app di subdomain db-* |
| #51 | Link README ke db-* |
| #52 | Tulis ulang bagian arsitektur README |
| #53 | Bot WA Fonnte: kirim QR pendaftaran & tagihan |
| #54 | Turnstile produksi + verifikasi token saat booking |
| #55 | App pasien: akun, riwayat janji, tagihan, dokumen, D1 baru |
| #56 | QR pasien bertanda tangan + check-in online di app inti |
| #57 | Sesi staf server-side untuk semua API inti |
| #58 | Agen intake pra-kunjungan + checkpoint |
| #59 | AI scribe (dokter menyetujui draf) + cek keamanan resep berbasis aturan |
| #60 | Turnstile wajib cek action & hostname (+ host db-* ditambahkan) |
| #61 | Agen pemulihan pasca-kunjungan, pengingat obat, eskalasi ke klinik |
| #62 | Hapus data klinis karangan untuk pasien nyata (demo hanya RM-260101-0001/RM-260102-0002) |
| #63 | Multi-cabang + command center real-time |
| #64 | Hapus dead code, dependensi & script rusak |

## 5. Fitur per aplikasi
**Pasien (`/mobile`):** daftar/login, profil, booking per cabang (Turnstile dilewati kalau sesi pasien sendiri), batal dan jadwal ulang janji, riwayat tagihan, kirim dokumen via WA, QR check-in, intake pra-kunjungan (pakai consent AI), pusat pemulihan (lapor kondisi, pengingat obat).

**Inti (staf):**
- Check-in QR (Modul 5).
- Kotak masuk checkpoint (`/modul/checkpoint`).
- Command center (`/modul/command-center`).
- Multi-cabang dengan data nyata: transfer antar cabang.
- Rawat jalan:
  - Panel draf scribe.
  - Panel keamanan resep. Simpan diblokir kalau ada isu fatal.
- Login lewat server.

**Server utama:** `src/server/` berisi:
- `whatsapp.ts`, `qrPng.ts` (encoder PNG sendiri karena `QRCode.toBuffer` macet di Worker), `turnstile.ts`.
- `patientPortalService.ts`, `patientRegistry.ts`, `patientAccountRoutes.ts`.
- `checkinToken.ts`, `checkinRoutes.ts`.
- `intakeAgent.ts`, `intakeRoutes.ts`.
- `clinicalSafety.ts`, `clinicalAgentRoutes.ts`.
- `recoveryAgent.ts`, `recoveryRoutes.ts`.
- `branchRoutes.ts`, `staffAuth.ts`, `staffSeed.ts`.

## 6. Masalah diketahui & risiko (WAJIB perhatikan)
1. **Rotasi token** yang pernah ditempel di chat: Fonnte, Xendit, aksita. Buat token baru lalu `wrangler secret put`.
2. **Password demo** (admin123, rmik123, dst. di `staffSeed.ts`) harus diganti sebelum produksi nyata.
3. ~~RBAC modul di sisi klien~~ → **selesai (P1)**. Sisa: API lintas modul (pasien, janji temu, check-in, dossier, AI klinis umum) cukup sesi staf valid; webhook pihak ketiga (mis. callback QRIS) masih terhalang gerbang staf, perlu jalur webhook bertanda tangan saat QRIS.
4. Akun lama yang dibuat dari UI hanya tersimpan di localStorage dan harus dibuat ulang.
5. Data bed belum punya field cabang, jadi semua bed terhitung di cabang utama.
6. Halaman Multi-Branch hanya tampil di mode rumah sakit.
7. Key Xendit "MUYS…" ditolak (INVALID_API_KEY), kemungkinan itu token webhook, bukan secret key.
8. Banyak layar bridging masih "Mode simulasi" (lihat P3–P4). Kirim gambar/dokumen WA butuh link https publik (belum ada upload berkas ke storage).

## 7. Rencana lanjutan (prioritas)
| Kode | Pekerjaan | Butuh dari user |
|---|---|---|
| ~~P1~~ ✅ | RBAC per modul di server: `src/server/rolePermissions.ts` (`API_MODULE_RULES`, override di `inti.rolePermissions`), cek di gerbang `staffAuth.ts` (403 `MODULE_FORBIDDEN`), endpoint `GET/PUT/DELETE /api/staff/permissions[/:roleId]`, layar Roles & Permissions menyimpan ke server, `tests/rolePermissions.test.ts` | – |
| ~~P2~~ ✅ | WA Gateway live: `src/server/whatsAppGatewayRoutes.ts` (`/api/v1/whatsapp/status|messages|send`, log `inti.waOutbox`, batas 30 pesan/10 menit/staf), layar `WAGatewayBridging.tsx` tanpa data palsu, tombol cepat `GenericModuleContent.tsx`, APAM `POST /api/v1/patient-notifications/broadcast` (in-app; salinan WA hanya 1 pasien), `tests/whatsAppGateway.test.ts` | – |
| **QRIS** | Xendit QRIS + tagihan kasir di server: buat QR, terima webhook bayar, update `tagihan` | Secret key `xnd_development_…` + token verifikasi webhook |
| **P3 (kode tersedia; validasi sandbox menunggu kredensial)** | SATUSEHAT sandbox: OAuth2, lookup IHS pasien/praktisi, dan pengiriman FHIR transaction Bundle (`src/server/satuSehat.ts`; UI `Bridging/SatuSehatBridging.tsx`) | Set secrets Worker `SATUSEHAT_CLIENT_ID`, `SATUSEHAT_CLIENT_SECRET`, `SATUSEHAT_ORG_ID`; tes sandbox nyata belum dijalankan |
| **P3** | VClaim BPJS: peserta, SEP, rujukan (`VClaimBridging.tsx`, `BPJS/Tabs/*`, `Registration/Tabs/RujukanTab.tsx`, `PenjaminTab.tsx`) | cons-id, secret, user key |
| **P4** | Mobile JKN (antrean), Vedika, BPJS e-RM, Veronisa, HFIS/SIRANAP | Kredensial masing-masing |
| **P4** | Orthanc PACS (upload DICOM), Sertisign/BSrE (TTE), sinkron KFA Kemenkes | URL server + kredensial |
| Kecil | Field `cabang_id` pada bed; Multi-Branch di semua mode; form rujukan manual (`RujukanBPJS.tsx:183` masih placeholder) | – |

Prinsip setiap integrasi:
- Kredensial disimpan sebagai secret worker.
- Kalau secret belum ada, layar tetap pakai "Mode simulasi" dan beri label jelas.
- Data contoh tidak boleh tampil seolah data nyata.
- Setiap integrasi wajib punya test.

## 8. Aturan kerja
- Laporan selalu **caveman**: 1–3 baris, format `[Status] File:Simbol -> perubahan`.
- Jangan tulis nilai secret/token ke file, commit, atau chat.
- Alur: branch `claude/…` → commit → push → PR draft → CI hijau → merge → deploy.

## 9. Lanjutkan (tempel ke sesi baru)
```
Baca "docs/perkembangan myitaru.md" di repo MYAPP. P1 & P2 selesai. Lanjutkan bagian 7: QRIS (butuh secret key Xendit)
atau P3 SatuSehat/VClaim (butuh kredensial), atau tugas "Kecil". Ikuti aturan di bagian 8. Laporan pakai caveman.
```

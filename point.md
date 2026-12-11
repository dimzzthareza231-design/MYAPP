# Catatan Diskusi — Fix /modul/operasi

- Masalah: `/modul/operasi` (Modul RS, Dokter/DPJP) error "Maximum update depth exceeded".
- Root cause: `KamarOperasi.tsx` panggil `localStorage.setItem` tanpa try/catch → `QuotaExceededError` (storage ~4.6M char: `db_pasien`/`hospital_pasien` ~1.5M, `db_resumes`/`hospital_resumes` ~0.7M).
- `ErrorBoundary.getDerivedStateFromError` "auto-heal" quota error dengan `hasError:false` → render ulang → error lagi → loop tak hingga.
- Fix: helper `persistToStorage` (try/catch) di KamarOperasi; ErrorBoundary tampilkan fallback, tidak render ulang.
- Verifikasi: Playwright login → halaman Pasien Operasi tampil; `npm test` 91/91; tsc/lint/build lolos.
- Commit `dd8e392` di branch `claude/nice-gates-6ta0y1`; draft PR: https://github.com/dimzzthareza231-design/MYITARU-APP/pull/97
- Follow-up: data seed besar terduplikasi di localStorage (`db_*` vs `hospital_*`) — sumber tekanan quota, modul lain bisa kena juga.

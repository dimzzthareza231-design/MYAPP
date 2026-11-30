# Kebijakan Keamanan

Sistem ini mengelola data kesehatan yang bersifat sensitif. Keamanan adalah prioritas.

## Versi yang Didukung

| Versi        | Didukung |
| ------------ | -------- |
| 1.x (`main`) | ✅       |

## Melaporkan Celah Keamanan

**Jangan** membuka _issue_ publik untuk celah keamanan. Gunakan fitur
[Private vulnerability reporting](https://github.com/dimzzthareza231-design/MYAPP/security/advisories/new)
di GitHub. Sertakan deskripsi, langkah reproduksi, dan dampak yang mungkin terjadi.

Laporan akan ditanggapi dalam 7 hari kerja.

## Praktik Keamanan

- Secret disimpan via `wrangler secret put` / variabel lingkungan, bukan di kode.
- Data di repositori adalah data contoh; jangan menggunakan data pasien asli.
- Akses aplikasi inti menggunakan RBAC dan MFA untuk peran klinis & admin.

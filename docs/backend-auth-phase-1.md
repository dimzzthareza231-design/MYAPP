# Fase 1: Auth staf dan gateway Python

Fase ini menambahkan tabel SQL untuk akun staf, override RBAC, dan audit auth; router FastAPI yang setara dengan route staf Express; serta routing Worker yang tetap opt-in. Tidak ada origin Python produksi yang disetel di repository ini. Jika `PYTHON_API_ORIGIN` tidak ada, Worker tetap memakai Express dan D1. Jika variabel itu disetel, Worker mewajibkan HTTPS dan mengembalikan error eksplisit ketika upstream gagal; ia tidak diam-diam kembali ke Express.

## Migrasi state D1

Jalankan Alembic pada database FastAPI tujuan:

```powershell
python -m alembic -c backend\alembic.ini upgrade head
```

Ekspor hanya koleksi auth dari D1 inti ke file lokal. File ini memuat akun, alamat email, serta hash kata sandi dan harus diperlakukan sebagai data sensitif:

```powershell
wrangler d1 execute myitaru-app-inti --remote --command "SELECT name, data FROM app_state WHERE name IN ('inti.staffAccounts','inti.rolePermissions')" --json > staff-auth-export.json
```

Atur `DATABASE_URL` ke database FastAPI yang telah dimigrasikan, lalu validasi tanpa menulis:

```powershell
python scripts\import_staff_state.py --input staff-auth-export.json
```

Setelah memeriksa sumber dan database tujuan, jalankan ulang dengan `--apply`. Importer menolak tabel tujuan yang sudah berisi state, menggabungkan akun bawaan dengan override D1, memvalidasi username/email dan role, serta memeriksa ulang row count dan checksum di dalam transaksi. Marker `staff_auth_import` ditulis hanya setelah pemeriksaan tersebut berhasil; FastAPI menolak seluruh operasi auth sampai marker itu tersedia. Jangan menonaktifkan `STAFF_STATE_IMPORT_REQUIRED` pada layanan produksi.

## Aktifkan routing

Setelah import dan uji login/RBAC berhasil, set `PYTHON_API_ORIGIN` pada konfigurasi Worker ke **origin HTTPS root** FastAPI, misalnya `https://api.example.internal`—tanpa path, query, userinfo, atau fragment. Atur `STAFF_SESSION_SECRET` sebagai secret yang sama pada Worker dan layanan FastAPI; jangan menyimpan secret di `[vars]`. Jangan menambahkan origin produksi ke konfigurasi sampai layanan tersebut tersedia dan data import telah diverifikasi.

Saat aktif, `/api/staff/*` dan `/api/ai/*` diteruskan ke FastAPI. Route terlindungi lama yang masih berjalan di Express memperoleh keputusan dari endpoint FastAPI `/api/staff/authorize`; assertion HMAC yang terikat ke method/path berlaku 30 detik dan diverifikasi ulang Express. Request auth lama gagal tertutup bila FastAPI tidak tersedia. Domain API lain dan penyimpanan D1-nya tidak dipindahkan oleh fase ini.

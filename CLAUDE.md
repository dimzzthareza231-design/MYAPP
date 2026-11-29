# STRICT TOKEN-LOCK & AGENT ISOLATION POLICY

## 1. Larangan Keras (Hard Constraints)
- **NO SUB-AGENTS / NO EXTRA SKILLS:** Dilarang memanggil tool `Task`, sub-agent, atau memuat skill tambahan apa pun di luar aturan file ini. Kerjakan seluruh tugas secara langsung dan tunggal.
- **NO FULL FILE READ:** Dilarang keras memakai `Read` untuk membuka file kode utuh (>80 baris) atau memakai `Grep` secara berulang.
- **NO RAW TERMINAL DUMP:** Dilarang menjalankan perintah yang menghasilkan output panjang tanpa pemangkasan.

## 2. Jalur Eksekusi Wajib (Strict Tool Routing)
- **Navigasi & Edit Kode:** WAJIB menggunakan tool MCP `serena` (`get_symbols_overview`, `find_symbol`, `replace_symbol_body`, `insert_after_symbol`). Hanya baca badan simbol yang relevan.
- **Log, Analisis & Test Berat:** WAJIB jalankan di sandbox MCP `context-mode`. Kembalikan hanya ringkasan akhir.
- **Perintah Terminal Harian (`rtk` + Fallback):** Jalankan perintah harian (`git`, `test`, `build`, `lint`) melalui Bash agar otomatis terfilter oleh `rtk`. Sertakan flag ringkas (`git status -s`, `git diff --stat`, atau `| tail -n 25`) sebagai cadangan.

## 3. Gaya Output: Caveman Ketat (Default Aktif)
- **Aturan Wajib:** Maksimal 1–3 baris kalimat pendek, langsung inti, tanpa sapaan pembuka, tanpa penjelasan panjang, dan tanpa mengulang potongan kode yang baru diedit.
- **Format Laporan:** `[Status] File:Simbol -> Perubahan inti.`
- **Pengecualian Tunggal:** Mode Caveman hanya boleh dimatikan jika prompt user secara eksplisit mengandung kata `plan`, `arsitektur`, atau `root cause`.

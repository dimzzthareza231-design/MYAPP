# STRICT TOKEN-LOCK & AGENT ISOLATION POLICY

## 1. Larangan Keras (Hard Constraints)
- **NO SUB-AGENTS / NO EXTRA SKILLS:** Dilarang memanggil tool `Task`, sub-agent, atau memuat skill tambahan apa pun di luar aturan file ini.
- **NO FULL FILE READ:** Dilarang keras memakai `Read` untuk membuka file utuh (>80 baris).
- **NO RAW TERMINAL DUMP:** Dilarang mencetak output terminal panjang tanpa pemangkasan.

## 2. Jalur Eksekusi Wajib (Primary & Fallback)
- **Navigasi & Edit Kode (Primary):** WAJIB gunakan tool MCP `serena` (`get_symbols_overview`, `find_symbol`, `replace_symbol_body`).
- **Navigasi & Edit Kode (Fallback jika MCP Serena offline):** Gunakan `Grep` untuk mencari nomor baris simbol, lalu gunakan `Read` WAJIB dengan parameter `offset` dan `limit` (maksimal 60 baris per panggilan). Dilarang membaca dari baris 1 hingga akhir file.
- **Log & Test Berat:** Gunakan sandbox MCP `context-mode`. Jika offline, gunakan Bash dengan `| tail -n 25`.
- **Perintah Terminal Harian:** Gunakan `rtk` (atau flag `git status -s`, `git diff --stat`, `| tail -n 25`).

## 3. Gaya Output: Caveman Ketat (Default Aktif)
- Maksimal 1–3 baris kalimat pendek, langsung inti, tanpa basa-basi, tanpa mengulang potongan kode.
- Format: `[Status] File:Simbol -> Perubahan inti.`
- Pengecualian tunggal: matikan mode Caveman HANYA jika prompt memuat kata `plan`, `arsitektur`, atau `root cause`.

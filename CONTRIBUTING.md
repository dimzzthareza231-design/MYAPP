# Panduan Kontribusi

Terima kasih telah tertarik berkontribusi pada **MYITARU SIMK**.

## Alur Kerja

1. _Fork_ repositori dan buat branch dari `main`:
   `git checkout -b feat/nama-fitur`
2. Instal dependensi: `npm install --legacy-peer-deps`
3. Lakukan perubahan, lalu pastikan lolos:
   ```bash
   npm run typecheck
   npm test
   npm run test:py
   npm run format:check
   npm run build
   ```
4. Commit memakai format [Conventional Commits](https://www.conventionalcommits.org/id/):
   `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`
5. Buka _pull request_ ke `main` dan isi templat PR.

## Standar Kode

- TypeScript `strict`; hindari `any` bila memungkinkan.
- Komponen React berupa _function component_ + hooks.
- Gunakan Tailwind CSS untuk styling.
- Jangan pernah meng-commit secret, API key, atau data pasien asli.

## Melaporkan Bug & Usulan Fitur

Gunakan templat di tab **Issues**. Sertakan langkah reproduksi, perilaku yang diharapkan,
dan tangkapan layar bila relevan.

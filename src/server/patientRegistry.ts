/**
 * Database pasien terstruktur (Cloudflare D1 `myitaru-app-pasien`, binding `DB_PASIEN`).
 *
 * Setiap store yang didaftarkan dicerminkan per baris ke tabelnya sendiri setelah tiap request
 * API: hanya baris yang isinya berubah yang di-upsert (dibandingkan lewat kolom `row_hash`).
 * Dengan begitu semua data pasien, baik dari portal maupun yang diinput staf, tersimpan
 * di tabel `pasien`, `janji_temu`, dan `tagihan` yang bisa di-query langsung.
 * Tanpa binding (mis. `npm run dev` lokal) modul ini tidak melakukan apa-apa.
 */
import type { D1Like } from './persistence';

export const PATIENT_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS pasien (
    no_rm TEXT PRIMARY KEY,
    nik TEXT,
    nama TEXT NOT NULL,
    tanggal_lahir TEXT,
    jenis_kelamin TEXT,
    no_hp TEXT,
    email TEXT,
    alamat TEXT,
    golongan_darah TEXT,
    penjamin TEXT,
    no_bpjs TEXT,
    status TEXT,
    alergi TEXT,
    riwayat_penyakit TEXT,
    kontak_darurat_nama TEXT,
    kontak_darurat_hp TEXT,
    created_at TEXT,
    updated_at TEXT NOT NULL,
    row_hash TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS janji_temu (
    id TEXT PRIMARY KEY,
    no_rm TEXT NOT NULL,
    pasien_nama TEXT,
    poli TEXT,
    dokter TEXT,
    tanggal TEXT,
    jam_praktek TEXT,
    nomor_antrian TEXT,
    status TEXT,
    tipe TEXT,
    keluhan TEXT,
    sumber TEXT,
    checked_in_at TEXT,
    checked_in_by TEXT,
    cabang_id TEXT,
    created_at TEXT,
    updated_at TEXT NOT NULL,
    row_hash TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tagihan (
    invoice_number TEXT PRIMARY KEY,
    no_rm TEXT NOT NULL,
    penjamin TEXT,
    status TEXT,
    total_biaya INTEGER,
    ditanggung_penjamin INTEGER,
    sisa_tagihan INTEGER,
    items TEXT,
    created_at TEXT,
    updated_at TEXT NOT NULL,
    row_hash TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS pre_visit_brief (
    id TEXT PRIMARY KEY,
    appointment_id TEXT,
    no_rm TEXT NOT NULL,
    status TEXT,
    consent_ai INTEGER,
    keluhan TEXT,
    brief TEXT,
    red_flags TEXT,
    ai_model TEXT,
    ai_generated INTEGER,
    edited_by_patient INTEGER,
    reviewed_by TEXT,
    reviewed_at TEXT,
    created_at TEXT,
    sent_at TEXT,
    updated_at TEXT NOT NULL,
    row_hash TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS checkpoint (
    id TEXT PRIMARY KEY,
    type TEXT,
    status TEXT,
    urgency TEXT,
    roles TEXT,
    no_rm TEXT,
    appointment_id TEXT,
    ref_id TEXT,
    summary TEXT,
    created_at TEXT,
    resolved_at TEXT,
    resolved_by TEXT,
    resolution_note TEXT,
    updated_at TEXT NOT NULL,
    row_hash TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS laporan_pemulihan (
    id TEXT PRIMARY KEY,
    appointment_id TEXT,
    no_rm TEXT NOT NULL,
    status TEXT,
    kondisi TEXT,
    skala INTEGER,
    efek_samping TEXT,
    catatan TEXT,
    ringkasan TEXT,
    ai_generated INTEGER,
    perlu_perhatian INTEGER,
    urgensi TEXT,
    checkpoint_id TEXT,
    balasan TEXT,
    created_at TEXT,
    sent_at TEXT,
    updated_at TEXT NOT NULL,
    row_hash TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_janji_temu_rm ON janji_temu (no_rm, tanggal)',
  'CREATE INDEX IF NOT EXISTS idx_tagihan_rm ON tagihan (no_rm)',
  'CREATE INDEX IF NOT EXISTS idx_pasien_hp ON pasien (no_hp)',
];

/** Kolom yang ditambahkan setelah tabel pertama kali dibuat (ALTER diabaikan bila sudah ada). */
export const PATIENT_MIGRATIONS: string[] = [
  'ALTER TABLE janji_temu ADD COLUMN sumber TEXT',
  'ALTER TABLE janji_temu ADD COLUMN checked_in_at TEXT',
  'ALTER TABLE janji_temu ADD COLUMN checked_in_by TEXT',
  'ALTER TABLE janji_temu ADD COLUMN cabang_id TEXT',
];

type Row = Record<string, string | number | null>;

interface Mirror {
  table: string;
  key: string;
  rows: () => Row[];
  hashes: Map<string, string> | null; // null = belum dimuat dari D1
}

const mirrors: Mirror[] = [];
let db: D1Like | undefined;
let schemaReady = false;

function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36) + ':' + s.length.toString(36);
}

/** Daftarkan store yang dicerminkan ke `table` (kolom = kunci objek hasil `rows()`). */
export function mirrorTable(table: string, key: string, rows: () => Row[]) {
  mirrors.push({ table, key, rows, hashes: null });
}

export function configurePatientRegistry(binding: D1Like | undefined) {
  if (binding !== db) {
    db = binding;
    schemaReady = false;
    for (const m of mirrors) m.hashes = null;
  }
}

export function patientRegistryEnabled(): boolean {
  return !!db;
}

async function ensureSchema() {
  if (schemaReady || !db) return;
  for (const sql of PATIENT_SCHEMA) await db.prepare(sql).bind().run();
  for (const sql of PATIENT_MIGRATIONS) {
    try {
      await db.prepare(sql).bind().run();
    } catch {
      // kolom sudah ada
    }
  }
  schemaReady = true;
}

/** Upsert baris yang berubah sejak sinkron terakhir. Mengembalikan jumlah baris per tabel. */
export async function flushPatientRegistry(): Promise<Record<string, number>> {
  const written: Record<string, number> = {};
  if (!db) return written;
  await ensureSchema();
  const now = new Date().toISOString();
  for (const m of mirrors) {
    if (!m.hashes) {
      const { results } = await db
        .prepare(`SELECT ${m.key} AS k, row_hash AS h FROM ${m.table}`)
        .bind()
        .all<{ k: string; h: string }>();
      m.hashes = new Map(results.map((r) => [String(r.k), String(r.h)]));
    }
    const statements: unknown[] = [];
    const pending: [string, string][] = [];
    for (const row of m.rows()) {
      const k = String(row[m.key] ?? '');
      if (!k) continue;
      const h = hash(JSON.stringify(row));
      if (m.hashes.get(k) === h) continue;
      const full: Row = { ...row, updated_at: now, row_hash: h };
      const cols = Object.keys(full);
      const sql =
        `INSERT INTO ${m.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) ` +
        `ON CONFLICT(${m.key}) DO UPDATE SET ${cols.filter((c) => c !== m.key).map((c) => `${c} = excluded.${c}`).join(', ')}`;
      statements.push(db.prepare(sql).bind(...cols.map((c) => full[c] ?? null)));
      pending.push([k, h]);
    }
    if (statements.length === 0) continue;
    for (let i = 0; i < statements.length; i += 50) {
      const chunk = statements.slice(i, i + 50);
      if (db.batch) await db.batch(chunk);
      else for (const s of chunk) await (s as { run(): Promise<unknown> }).run();
    }
    for (const [k, h] of pending) m.hashes.set(k, h);
    written[m.table] = pending.length;
  }
  return written;
}

/** Baca baris tabel tagihan milik pasien (riwayat tagihan). Kosong bila D1 tidak tersedia. */
export async function listBillingRows(no_rm: string): Promise<Row[]> {
  if (!db) return [];
  await ensureSchema();
  const { results } = await db
    .prepare('SELECT * FROM tagihan WHERE no_rm = ? ORDER BY created_at DESC')
    .bind(no_rm)
    .all<Row>();
  return results;
}

/** Untuk test. */
export function _resetPatientRegistryForTests() {
  mirrors.length = 0;
  db = undefined;
  schemaReady = false;
}

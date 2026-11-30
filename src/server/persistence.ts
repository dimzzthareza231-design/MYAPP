/**
 * Persistensi store in-memory API ke Cloudflare D1.
 *
 * Setiap store (array, Map, objek, atau nilai `let`) didaftarkan sebagai "koleksi" dan
 * disimpan sebagai satu baris JSON di tabel `app_state` pada database D1 yang ditentukan.
 * - `syncFromDb()` dipanggil sebelum request: memuat koleksi yang versinya berubah
 *   (atau semua saat pertama kali), sehingga isolate Worker lain tetap konsisten.
 * - `flushToDb()` dipanggil sesudah request: menyimpan koleksi yang isinya berubah.
 * Tanpa binding D1 (mis. `npm run dev` lokal) modul ini tidak melakukan apa-apa.
 */

export type DbKey = 'inti' | 'publik' | 'karyawan';

/** Subset API D1Database yang dipakai (hindari ketergantungan tipe Workers). */
export interface D1Like {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      run(): Promise<unknown>;
      all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
      first<T = Record<string, unknown>>(): Promise<T | null>;
    };
    all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  };
  batch?(statements: unknown[]): Promise<unknown>;
}

interface Collection {
  name: string;
  db: DbKey;
  dump: () => unknown;
  load: (data: unknown) => void;
  snapshot?: string;
  version: number;
}

const collections = new Map<string, Collection>();
let databases: Partial<Record<DbKey, D1Like>> = {};
const readyTables = new Set<DbKey>();

const CREATE_TABLE =
  'CREATE TABLE IF NOT EXISTS app_state (name TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)';

function register(c: Omit<Collection, 'version'>) {
  if (collections.has(c.name)) throw new Error(`Koleksi persistence ganda: ${c.name}`);
  collections.set(c.name, { ...c, version: 0 });
}

/**
 * Simpan array (isi diganti in-place saat dimuat, referensi tetap sama).
 * `maxItems` membatasi jumlah elemen yang disimpan (elemen awal dipertahankan) agar baris D1 tidak membengkak.
 */
export function persistArray<T>(name: string, db: DbKey, arr: T[], maxItems?: number): T[] {
  register({
    name,
    db,
    dump: () => (maxItems ? arr.slice(0, maxItems) : arr),
    load: (data) => {
      if (Array.isArray(data)) arr.splice(0, arr.length, ...(data as T[]));
    },
  });
  return arr;
}

/** Simpan Map dengan nilai yang bisa di-JSON-kan. */
export function persistMap<K, V>(name: string, db: DbKey, map: Map<K, V>): Map<K, V> {
  register({
    name,
    db,
    dump: () => Array.from(map.entries()),
    load: (data) => {
      if (!Array.isArray(data)) return;
      map.clear();
      for (const [k, v] of data as [K, V][]) map.set(k, v);
    },
  });
  return map;
}

/** Simpan objek biasa (kunci diganti in-place). */
export function persistObject<T extends Record<string, unknown>>(name: string, db: DbKey, obj: T): T {
  register({
    name,
    db,
    dump: () => obj,
    load: (data) => {
      if (!data || typeof data !== 'object') return;
      for (const k of Object.keys(obj)) delete obj[k];
      Object.assign(obj, data);
    },
  });
  return obj;
}

/** Simpan variabel `let` lewat getter/setter. */
export function persistValue<T>(name: string, db: DbKey, get: () => T, set: (v: T) => void) {
  register({ name, db, dump: get, load: (data) => data !== undefined && set(data as T) });
}

/** Pasang binding D1 (dipanggil Worker pada setiap request). */
export function configurePersistence(dbs: Partial<Record<DbKey, D1Like | undefined>>) {
  databases = Object.fromEntries(Object.entries(dbs).filter(([, v]) => v)) as Partial<Record<DbKey, D1Like>>;
}

export function persistenceEnabled(): boolean {
  return Object.keys(databases).length > 0;
}

async function ensureTable(key: DbKey, db: D1Like) {
  if (readyTables.has(key)) return;
  await db.prepare(CREATE_TABLE).bind().run();
  readyTables.add(key);
}

function byDb(): Map<DbKey, Collection[]> {
  const out = new Map<DbKey, Collection[]>();
  for (const c of collections.values()) {
    if (!databases[c.db]) continue;
    const list = out.get(c.db) ?? [];
    list.push(c);
    out.set(c.db, list);
  }
  return out;
}

/** Muat koleksi yang lebih baru di D1 ke memori. */
export async function syncFromDb(): Promise<void> {
  await Promise.all(
    Array.from(byDb()).map(async ([key, list]) => {
      const db = databases[key]!;
      await ensureTable(key, db);
      const { results } = await db.prepare('SELECT name, version FROM app_state').bind().all<{ name: string; version: number }>();
      const remote = new Map(results.map((r) => [r.name, Number(r.version)]));
      const stale = list.filter((c) => remote.has(c.name) && remote.get(c.name) !== c.version);
      if (stale.length === 0) return;
      const placeholders = stale.map(() => '?').join(',');
      const rows = await db
        .prepare(`SELECT name, data, version FROM app_state WHERE name IN (${placeholders})`)
        .bind(...stale.map((c) => c.name))
        .all<{ name: string; data: string; version: number }>();
      for (const row of rows.results) {
        const c = collections.get(row.name);
        if (!c) continue;
        try {
          c.load(JSON.parse(row.data));
          c.snapshot = row.data;
          c.version = Number(row.version);
        } catch (err) {
          console.error(`[persistence] gagal memuat ${row.name}:`, err);
        }
      }
    }),
  );
}

/** Simpan koleksi yang berubah sejak sinkron/simpan terakhir. Mengembalikan nama yang disimpan. */
export async function flushToDb(): Promise<string[]> {
  const saved: string[] = [];
  const now = new Date().toISOString();
  await Promise.all(
    Array.from(byDb()).map(async ([key, list]) => {
      const db = databases[key]!;
      await ensureTable(key, db);
      for (const c of list) {
        let json: string;
        try {
          json = JSON.stringify(c.dump());
        } catch (err) {
          console.error(`[persistence] ${c.name} tidak bisa diserialisasi:`, err);
          continue;
        }
        if (json === c.snapshot) continue;
        const row = await db
          .prepare(
            'INSERT INTO app_state (name, data, version, updated_at) VALUES (?, ?, 1, ?) ' +
              'ON CONFLICT(name) DO UPDATE SET data = excluded.data, version = app_state.version + 1, updated_at = excluded.updated_at ' +
              'RETURNING version',
          )
          .bind(c.name, json, now)
          .first<{ version: number }>();
        c.snapshot = json;
        c.version = Number(row?.version ?? c.version + 1);
        saved.push(c.name);
      }
    }),
  );
  return saved;
}

/** Untuk test. */
export function _resetPersistenceForTests() {
  collections.clear();
  databases = {};
  readyTables.clear();
}

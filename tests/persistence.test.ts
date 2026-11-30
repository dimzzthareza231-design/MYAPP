import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  persistArray,
  persistMap,
  persistValue,
  configurePersistence,
  syncFromDb,
  flushToDb,
  _resetPersistenceForTests,
  type D1Like,
} from '../src/server/persistence.ts';

/** D1 tiruan di atas SQLite in-memory dengan API prepare/bind/run/all/first. */
function fakeD1(sqlite = new DatabaseSync(':memory:')): D1Like & { sqlite: DatabaseSync } {
  const stmt = (sql: string, values: unknown[] = []) => ({
    run: async () => sqlite.prepare(sql).run(...(values as never[])),
    all: async () => ({ results: sqlite.prepare(sql).all(...(values as never[])) as never[] }),
    first: async () => (sqlite.prepare(sql).get(...(values as never[])) ?? null) as never,
  });
  return {
    sqlite,
    prepare: (sql: string) => ({ ...stmt(sql), bind: (...values: unknown[]) => stmt(sql, values) }),
  };
}

beforeEach(() => _resetPersistenceForTests());

test('seed ditulis saat D1 kosong dan tidak ditulis ulang bila tidak berubah', async () => {
  const db = fakeD1();
  const items = persistArray('t.items', 'inti', [{ id: 1 }]);
  configurePersistence({ inti: db });
  await syncFromDb();
  assert.deepEqual(await flushToDb(), ['t.items']);
  assert.deepEqual(await flushToDb(), []);
  items.push({ id: 2 });
  assert.deepEqual(await flushToDb(), ['t.items']);
  const row = db.sqlite.prepare("SELECT data, version FROM app_state WHERE name='t.items'").get() as { data: string; version: number };
  assert.equal(row.version, 2);
  assert.deepEqual(JSON.parse(row.data), [{ id: 1 }, { id: 2 }]);
});

test('isolate baru memuat data tersimpan (data tidak hilang)', async () => {
  const db = fakeD1();
  const a = persistArray('t.list', 'inti', ['seed']);
  const m = persistMap('t.map', 'inti', new Map<string, number>());
  let counter = 1;
  persistValue('t.counter', 'inti', () => counter, (v) => (counter = v));
  configurePersistence({ inti: db });
  await syncFromDb();
  a.push('baru');
  m.set('x', 42);
  counter = 7;
  await flushToDb();

  // Simulasikan cold start: store kembali ke seed, lalu sinkron dari D1
  _resetPersistenceForTests();
  const a2 = persistArray('t.list', 'inti', ['seed']);
  const m2 = persistMap('t.map', 'inti', new Map<string, number>());
  let counter2 = 1;
  persistValue('t.counter', 'inti', () => counter2, (v) => (counter2 = v));
  configurePersistence({ inti: db });
  await syncFromDb();
  assert.deepEqual(a2, ['seed', 'baru']);
  assert.equal(m2.get('x'), 42);
  assert.equal(counter2, 7);
  assert.deepEqual(await flushToDb(), []);
});

test('perubahan dari isolate lain dimuat saat sync berikutnya', async () => {
  const sqlite = new DatabaseSync(':memory:');
  const arr = persistArray('t.shared', 'karyawan', [0]);
  configurePersistence({ karyawan: fakeD1(sqlite) });
  await syncFromDb();
  await flushToDb();
  sqlite.prepare("UPDATE app_state SET data='[0,1,2]', version=version+1 WHERE name='t.shared'").run();
  await syncFromDb();
  assert.deepEqual(arr, [0, 1, 2]);
});

test('maxItems membatasi isi yang disimpan dan tanpa D1 tidak melakukan apa-apa', async () => {
  const db = fakeD1();
  persistArray('t.logs', 'inti', [1, 2, 3, 4], 2);
  configurePersistence({ inti: db });
  await flushToDb();
  const row = db.sqlite.prepare("SELECT data FROM app_state WHERE name='t.logs'").get() as { data: string };
  assert.deepEqual(JSON.parse(row.data), [1, 2]);

  _resetPersistenceForTests();
  persistArray('t.none', 'inti', [1]);
  configurePersistence({});
  await syncFromDb();
  assert.deepEqual(await flushToDb(), []);
});

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import express from 'express';
import {
  mirrorTable,
  configurePatientRegistry,
  flushPatientRegistry,
  listBillingRows,
  _resetPatientRegistryForTests,
} from '../src/server/patientRegistry.ts';
import { _resetPersistenceForTests, type D1Like } from '../src/server/persistence.ts';
import { registerPatientPortalRoutes, type ServerPatientRecord, type ServerAppointmentRecord } from '../src/server/patientPortalService.ts';
import { nextRm } from '../src/server/patientAccountRoutes.ts';

function fakeD1(sqlite = new DatabaseSync(':memory:')): D1Like & { sqlite: DatabaseSync } {
  const stmt = (sql: string, values: unknown[] = []) => ({
    run: async () => sqlite.prepare(sql).run(...(values as never[])),
    all: async () => ({ results: sqlite.prepare(sql).all(...(values as never[])) as never[] }),
    first: async () => (sqlite.prepare(sql).get(...(values as never[])) ?? null) as never,
  });
  return {
    sqlite,
    prepare: (sql: string) => ({ ...stmt(sql), bind: (...values: unknown[]) => stmt(sql, values) }),
    batch: async (list: unknown[]) => {
      for (const s of list) await (s as { run(): Promise<unknown> }).run();
    },
  };
}

beforeEach(() => {
  _resetPatientRegistryForTests();
  _resetPersistenceForTests();
  delete process.env.FONNTE_TOKEN;
  delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
});

test('registry hanya meng-upsert baris yang berubah', async () => {
  const rows = [{ no_rm: 'RM-1', nama: 'A' }, { no_rm: 'RM-2', nama: 'B' }];
  mirrorTable('pasien', 'no_rm', () => rows);
  const db = fakeD1();
  configurePatientRegistry(db);
  assert.deepEqual(await flushPatientRegistry(), { pasien: 2 });
  assert.deepEqual(await flushPatientRegistry(), {});
  rows[1].nama = 'B2';
  assert.deepEqual(await flushPatientRegistry(), { pasien: 1 });
  const saved = db.sqlite.prepare('SELECT nama FROM pasien ORDER BY no_rm').all() as { nama: string }[];
  assert.deepEqual(saved.map((r) => r.nama), ['A', 'B2']);

  // Isolate baru (hash dimuat dari D1): tidak menulis ulang baris yang sama
  _resetPatientRegistryForTests();
  mirrorTable('pasien', 'no_rm', () => rows);
  configurePatientRegistry(db);
  assert.deepEqual(await flushPatientRegistry(), {});
});

test('nextRm tidak bentrok dengan No. RM yang sudah ada', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const store = [{ no_rm: 'RM-261201-0102' }] as ServerPatientRecord[];
  assert.equal(nextRm(store, now), 'RM-261201-0103');
});

test('nextRm memakai tanggal Jakarta, bukan zona waktu mesin', () => {
  const now = new Date('2026-11-30T17:00:00Z');
  assert.equal(nextRm([], now), 'RM-261201-0101');
});

async function startApp() {
  const patientsStore: ServerPatientRecord[] = [];
  const appointmentsStore: ServerAppointmentRecord[] = [];
  const app = express();
  app.use(express.json());
  registerPatientPortalRoutes(app, { patientsStore, appointmentsStore, bedsStore: [] });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: (await res.json()) as any };
  };
  return { patientsStore, appointmentsStore, call, close: () => server.close() };
}

test('alur pasien: daftar akun, ubah profil, janji temu, batal & ubah jadwal, tagihan', async () => {
  const db = fakeD1();
  const t = await startApp();
  configurePatientRegistry(db);
  try {
    // Validasi pendaftaran
    assert.equal((await t.call('POST', '/api/patient/register', { nama: 'X' })).status, 400);
    const reg = await t.call('POST', '/api/patient/register', {
      nama: 'Sari Dewi', tanggal_lahir: '1995-03-02', nik: '3171010203950001', no_hp: '0812-3456-7890', jenis_kelamin: 'P',
    });
    assert.equal(reg.status, 201);
    assert.match(reg.data.profile.no_rm, /^RM-\d{6}-\d{4}$/);
    assert.equal(reg.data.profile.no_hp, '6281234567890');
    assert.equal(reg.data.whatsapp.status, 'not_configured');
    const token = reg.data.token;
    const rm = reg.data.profile.no_rm;
    // NIK ganda ditolak
    assert.equal((await t.call('POST', '/api/patient/register', { nama: 'Y', tanggal_lahir: '1990-01-01', nik: '3171010203950001', no_hp: '081299998888' })).status, 409);

    // Profil
    assert.equal((await t.call('GET', '/api/patient/profile')).status, 401);
    assert.equal((await t.call('PUT', '/api/patient/profile', { email: 'salah' }, token)).status, 400);
    const upd = await t.call('PUT', '/api/patient/profile', {
      email: 'sari@example.com', alamat: 'Jl. Melati 1', alergi: 'Penisilin, Udang', kontak_darurat_nama: 'Budi', kontak_darurat_hp: '081211112222',
    }, token);
    assert.equal(upd.status, 200);
    assert.deepEqual(upd.data.profile.alergi, ['Penisilin', 'Udang']);
    assert.equal(upd.data.profile.kontak_darurat_hp, '6281211112222');

    // Janji temu
    const besok = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const book = await t.call('POST', '/api/patient/appointments', {
      no_rm: rm, tanggal_lahir: '1995-03-02', poli_nama: 'Poli Umum', dokter_nama: 'dr. Uji', tanggal: besok, keluhan: 'Demam',
    });
    assert.equal(book.status, 201);
    const list = await t.call('GET', '/api/patient/appointments', undefined, token);
    assert.equal(list.data.appointments.length, 1);
    const apt = list.data.appointments[0];
    assert.equal(apt.bisa_diubah, true);
    assert.equal(apt.keluhan, 'Demam');

    const lusa = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
    assert.equal((await t.call('POST', `/api/patient/appointments/${apt.id}/reschedule`, { tanggal: '2000-01-01' }, token)).status, 400);
    const resch = await t.call('POST', `/api/patient/appointments/${apt.id}/reschedule`, { tanggal: lusa }, token);
    assert.equal(resch.data.appointment.tanggal, lusa);
    const cancel = await t.call('POST', `/api/patient/appointments/${apt.id}/cancel`, {}, token);
    assert.equal(cancel.data.appointment.status, 'Dibatalkan');
    assert.equal((await t.call('POST', `/api/patient/appointments/${apt.id}/cancel`, {}, token)).status, 409);

    // Pasien lain tidak bisa mengubah janji temu ini
    const other = await t.call('POST', '/api/patient/register', { nama: 'Lain', tanggal_lahir: '1980-01-01', no_hp: '081277776666' });
    assert.equal((await t.call('POST', `/api/patient/appointments/${apt.id}/cancel`, {}, other.data.token)).status, 404);

    // Tagihan
    const bills = await t.call('GET', '/api/patient/billings', undefined, token);
    assert.equal(bills.status, 200);
    // Pasien baru belum punya tagihan: tidak ada tagihan contoh
    assert.equal(bills.data.billings.length, 0);

    // Semua masuk ke D1 pasien
    const written = await flushPatientRegistry();
    assert.equal(written.pasien, 2);
    assert.equal(written.janji_temu, 1);
    assert.equal(written.tagihan, undefined);
    const row = db.sqlite.prepare('SELECT nama, email, kontak_darurat_nama, alergi FROM pasien WHERE no_rm = ?').get(rm) as any;
    assert.deepEqual([row.nama, row.email, row.kontak_darurat_nama, JSON.parse(row.alergi)], ['Sari Dewi', 'sari@example.com', 'Budi', ['Penisilin', 'Udang']]);
    const j = db.sqlite.prepare('SELECT status, tanggal, keluhan FROM janji_temu').get() as any;
    assert.deepEqual([j.status, j.tanggal, j.keluhan], ['Dibatalkan', lusa, 'Demam']);
    assert.equal((await listBillingRows(rm)).length, 0);
  } finally {
    t.close();
  }
});

test('booking: captcha wajib untuk tamu, sesi pasien sah cukup untuk No. RM sendiri', async () => {
  const t = await startApp();
  try {
    const reg = await t.call('POST', '/api/patient/register', { nama: 'Ani', tanggal_lahir: '1991-01-01', no_hp: '081233334444' });
    const { token } = reg.data;
    const rm = reg.data.profile.no_rm;
    process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY = '0x4AAAAAAA-real-secret';
    const orig = globalThis.fetch;
    const body = { no_rm: rm, tanggal_lahir: '1991-01-01', poli_nama: 'Poli Umum', dokter_nama: 'dr. Uji' };
    try {
      assert.equal((await t.call('POST', '/api/patient/appointments', body)).status, 403);
      assert.equal((await t.call('POST', '/api/patient/appointments', body, token)).status, 201);
      assert.equal((await t.call('POST', '/api/patient/appointments', { ...body, no_rm: 'RM-000000-0001' }, token)).status, 403);
    } finally {
      globalThis.fetch = orig;
      delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
    }
  } finally {
    t.close();
  }
});

test('pasien baru tidak mendapat data klinis contoh (tanda vital, lab, obat, tagihan)', async () => {
  const t = await startApp();
  try {
    const reg = await t.call('POST', '/api/patient/register', { nama: 'Baru', tanggal_lahir: '1999-09-09', no_hp: '081299990000' });
    const d = reg.data.dossier;
    assert.equal(d.vitalsLatest, null);
    assert.deepEqual(d.labRadResults, []);
    assert.deepEqual(d.medications, []);
    assert.deepEqual([d.billing.items.length, d.billing.totalBiaya, d.billing.status], [0, 0, 'Belum Ada Tagihan']);
    assert.equal((await t.call('POST', '/api/patient/billing/whatsapp', {}, reg.data.token)).status, 404);
  } finally {
    t.close();
  }
});

test('akun uji coba resmi tetap punya data contoh berlabel demo', async () => {
  const t = await startApp();
  try {
    t.patientsStore.push({ id: 'p-demo', no_rm: 'RM-260101-0001', nik: '', nama: 'Demo', tanggal_lahir: '1985-04-23', jenis_kelamin: 'P', alamat: '-', no_hp: '081200000001', golongan_darah: 'O', penjamin: 'Umum', status: 'Rawat Jalan', created_at: '2026-01-01' });
    const v = await t.call('POST', '/api/patient/verify', { no_rm: 'RM-260101-0001', tanggal_lahir: '1985-04-23' });
    assert.equal(v.status, 200);
    assert.equal(v.data.dossier.demo, true);
    assert.equal(v.data.dossier.vitalsLatest.date, 'Data contoh');
  } finally {
    t.close();
  }
});

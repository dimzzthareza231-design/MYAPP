import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { registerPatientPortalRoutes, type ServerPatientRecord, type ServerAppointmentRecord } from '../src/server/patientPortalService.ts';
import { _resetPersistenceForTests } from '../src/server/persistence.ts';
import { _resetPatientRegistryForTests } from '../src/server/patientRegistry.ts';
import { _resetRecoveryForTests } from '../src/server/recoveryRoutes.ts';
import { createCheckinToken } from '../src/server/checkinToken.ts';

beforeEach(() => {
  _resetPersistenceForTests();
  _resetPatientRegistryForTests();
  _resetRecoveryForTests();
  delete process.env.FONNTE_TOKEN;
  delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
});

async function startApp(role?: string) {
  const patientsStore: ServerPatientRecord[] = [];
  const appointmentsStore: ServerAppointmentRecord[] = [];
  const app = express();
  app.use(express.json());
  if (role) app.use((req, _res, next) => ((req as any).staff = { id: 'x', username: 'x', nama: 'X', roleId: role, email: '', provider: 'password' }, next()));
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
  return { call, appointmentsStore, close: () => server.close() };
}

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

test('booking per cabang, command center menghitung dari data asli, pindah cabang tercatat', async () => {
  const t = await startApp();
  try {
    const branches = (await t.call('GET', '/api/public/branches')).data.branches;
    assert.ok(branches.length >= 2);
    const [A, B] = branches.map((b: any) => b.id);

    const reg = await t.call('POST', '/api/patient/register', { nama: 'Ana', tanggal_lahir: '1990-01-01', no_hp: '081211110000' });
    const rm = reg.data.profile.no_rm;
    assert.equal((await t.call('POST', '/api/patient/appointments', { no_rm: rm, tanggal_lahir: '1990-01-01', poli_nama: 'Poli Umum', dokter_nama: 'dr. A', tanggal: today(), cabang_id: 'TIDAK-ADA' }, reg.data.token)).status, 400);
    const book = await t.call('POST', '/api/patient/appointments', { no_rm: rm, tanggal_lahir: '1990-01-01', poli_nama: 'Poli Umum', dokter_nama: 'dr. A', tanggal: today(), cabang_id: B }, reg.data.token);
    assert.equal(book.status, 201);

    // Kosong: tidak ada angka contoh
    let cc = (await t.call('GET', '/api/v1/command-center')).data;
    assert.equal(cc.ringkasan.antrean.total, 1);
    assert.equal(cc.ringkasan.antrean.online_belum_datang, 1);
    assert.equal(cc.per_cabang.find((b: any) => b.id === B).antrean.total, 1);
    assert.equal(cc.per_cabang.find((b: any) => b.id === A).antrean.total, 0);
    assert.equal(cc.ringkasan.pasien_baru_hari_ini, 1);

    // Check-in mengubah angka
    const { token: qr } = createCheckinToken(rm);
    const v = await t.call('POST', '/api/v1/checkin/verify', { qr });
    await t.call('POST', '/api/v1/checkin/confirm', { qr, appointment_id: v.data.today[0].id });
    cc = (await t.call('GET', `/api/v1/command-center?cabang=${B}`)).data;
    assert.deepEqual([cc.ringkasan.antrean.sudah_checkin, cc.ringkasan.antrean.online_belum_datang], [1, 0]);

    // Pindah cabang
    const aptId = v.data.today[0].id;
    assert.equal((await t.call('POST', '/api/v1/branches/transfer', { appointment_id: aptId, ke_cabang: A, alasan: 'x' })).status, 400);
    const tr = await t.call('POST', '/api/v1/branches/transfer', { appointment_id: aptId, ke_cabang: A, alasan: 'Alat tersedia di cabang tujuan' });
    assert.equal(tr.data.appointment.cabang_id, A);
    assert.equal(tr.data.appointment.riwayat_cabang[0].dari, B);
    cc = (await t.call('GET', '/api/v1/command-center')).data;
    assert.equal(cc.per_cabang.find((b: any) => b.id === A).antrean.total, 1);
    assert.equal((await t.call('GET', '/api/v1/command-center?cabang=NGAWUR')).status, 404);
  } finally {
    t.close();
  }
});

test('kelola cabang hanya admin; minimal satu cabang aktif; cabang nonaktif ditolak saat booking', async () => {
  const staff = await startApp('perawat');
  try {
    assert.equal((await staff.call('POST', '/api/v1/branches', { id: 'MYI-BDG', name: 'Bandung' })).status, 403);
  } finally {
    staff.close();
  }
  _resetPersistenceForTests();
  _resetPatientRegistryForTests();
  _resetRecoveryForTests();
  const admin = await startApp('admin');
  try {
    assert.equal((await admin.call('POST', '/api/v1/branches', { id: 'MYI-BDG', name: 'MYITARU Bandung', city: 'Bandung' })).status, 201);
    assert.equal((await admin.call('POST', '/api/v1/branches', { id: 'MYI-BDG', name: 'Dobel' })).status, 409);
    await admin.call('PUT', '/api/v1/branches/MYI-BDG', { aktif: false });
    const reg = await admin.call('POST', '/api/patient/register', { nama: 'Budi', tanggal_lahir: '1990-01-01', no_hp: '081211112222' });
    const r = await admin.call('POST', '/api/patient/appointments', { no_rm: reg.data.profile.no_rm, tanggal_lahir: '1990-01-01', poli_nama: 'Poli Umum', dokter_nama: 'dr. A', cabang_id: 'MYI-BDG' }, reg.data.token);
    assert.equal(r.status, 400);
    const all = (await admin.call('GET', '/api/v1/branches')).data.branches;
    for (const b of all.filter((x: any) => x.aktif).slice(0, -1)) await admin.call('PUT', `/api/v1/branches/${b.id}`, { aktif: false });
    const last = (await admin.call('GET', '/api/v1/branches')).data.branches.find((x: any) => x.aktif);
    assert.equal((await admin.call('PUT', `/api/v1/branches/${last.id}`, { aktif: false })).status, 400);
  } finally {
    admin.close();
  }
});

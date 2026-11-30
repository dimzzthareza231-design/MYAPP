import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { createCheckinToken, verifyCheckinToken, CHECKIN_TTL_SECONDS } from '../src/server/checkinToken.ts';
import { registerPatientPortalRoutes, type ServerPatientRecord, type ServerAppointmentRecord } from '../src/server/patientPortalService.ts';
import { _resetPersistenceForTests } from '../src/server/persistence.ts';
import { _resetPatientRegistryForTests } from '../src/server/patientRegistry.ts';
import { parseQrPayload } from '../src/utils/qr.ts';

beforeEach(() => {
  _resetPersistenceForTests();
  _resetPatientRegistryForTests();
  delete process.env.FONNTE_TOKEN;
  delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
  process.env.CHECKIN_QR_SECRET = 'test-secret-0123456789abcdef';
});

test('token check-in: sah, dipalsukan, kedaluwarsa, salah format', () => {
  const now = Date.UTC(2026, 11, 1, 2, 0, 0);
  const { token } = createCheckinToken('RM-261201-0101', now);
  const ok = verifyCheckinToken(token, now);
  assert.equal(ok.valid, true);
  assert.equal(ok.valid && ok.no_rm, 'RM-261201-0101');

  // Ganti No. RM tanpa tanda tangan baru → ditolak
  const forged = token.replace('RM-261201-0101', 'RM-261201-0999');
  assert.deepEqual(verifyCheckinToken(forged, now), { valid: false, reason: 'signature', message: verifyCheckinToken(forged, now).valid ? '' : (verifyCheckinToken(forged, now) as any).message });

  // Secret berbeda → ditolak
  process.env.CHECKIN_QR_SECRET = 'secret-lain-0123456789abcdef';
  assert.equal((verifyCheckinToken(token, now) as any).reason, 'signature');
  process.env.CHECKIN_QR_SECRET = 'test-secret-0123456789abcdef';

  assert.equal((verifyCheckinToken(token, now + (CHECKIN_TTL_SECONDS + 1) * 1000) as any).reason, 'expired');
  assert.equal((verifyCheckinToken('{"no_rm":"RM-1"}', now) as any).reason, 'format');
});

test('parser QR mengenali token check-in sebagai No. RM', () => {
  const { token } = createCheckinToken('RM-261201-0101');
  assert.deepEqual(parseQrPayload(token), { kind: 'rm', value: 'RM-261201-0101', checkinToken: token });
});

test('alur check-in: QR pasien → verifikasi staf → check-in → daftar online hari ini', async () => {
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
  try {
    const reg = await call('POST', '/api/patient/register', { nama: 'Rina', tanggal_lahir: '1993-07-07', no_hp: '081255556666' });
    const { token } = reg.data;
    const rm = reg.data.profile.no_rm;
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const book = await call('POST', '/api/patient/appointments', { no_rm: rm, tanggal_lahir: '1993-07-07', poli_nama: 'Poli Umum', dokter_nama: 'dr. Uji', tanggal: today }, token);
    assert.equal(book.status, 201);

    // Sebelum datang: tercatat sebagai booking online, belum check-in
    let list = await call('GET', '/api/v1/checkin/today');
    assert.equal(list.data.total, 1);
    assert.equal(list.data.sudah_checkin, 0);

    assert.equal((await call('GET', '/api/patient/checkin-qr')).status, 401);
    const qr = (await call('GET', '/api/patient/checkin-qr', undefined, token)).data.qr;
    assert.match(qr, /^MYITARU:CHECKIN:v1:/);

    // QR palsu ditolak
    const bad = await call('POST', '/api/v1/checkin/verify', { qr: qr.slice(0, -2) + 'xx' });
    assert.equal(bad.status, 400);
    assert.equal(bad.data.reason, 'signature');

    const v = await call('POST', '/api/v1/checkin/verify', { qr });
    assert.equal(v.status, 200);
    assert.equal(v.data.patient.nama, 'Rina');
    assert.equal(v.data.patient.no_hp, '6281****666');
    assert.equal(v.data.today.length, 1);
    assert.equal(v.data.today[0].sumber, 'online');

    const c = await call('POST', '/api/v1/checkin/confirm', { qr, appointment_id: v.data.today[0].id, petugas: 'Loket 1' });
    assert.equal(c.status, 200);
    assert.ok(c.data.appointment.checked_in_at);
    assert.equal(c.data.appointment.checked_in_by, 'Loket 1');
    const again = await call('POST', '/api/v1/checkin/confirm', { qr, appointment_id: v.data.today[0].id });
    assert.equal(again.data.already, true);

    list = await call('GET', '/api/v1/checkin/today');
    assert.equal(list.data.sudah_checkin, 1);

    // QR pasien lain tidak bisa dipakai untuk janji temu ini
    const other = await call('POST', '/api/patient/register', { nama: 'Lain', tanggal_lahir: '1980-01-01', no_hp: '081277778888' });
    const otherQr = (await call('GET', '/api/patient/checkin-qr', undefined, other.data.token)).data.qr;
    assert.equal((await call('POST', '/api/v1/checkin/confirm', { qr: otherQr, appointment_id: v.data.today[0].id })).status, 404);
  } finally {
    server.close();
  }
});

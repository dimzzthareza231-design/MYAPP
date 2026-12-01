import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { registerWhatsAppGatewayRoutes, _resetWhatsAppGatewayForTests } from '../src/server/whatsAppGatewayRoutes.ts';
import { registerPatientPortalRoutes } from '../src/server/patientPortalService.ts';
import { _resetPersistenceForTests } from '../src/server/persistence.ts';
import { _resetPatientRegistryForTests } from '../src/server/patientRegistry.ts';
import { ruleForRequest } from '../src/server/rolePermissions.ts';

const realFetch = globalThis.fetch;
let fonnteCalls: { url: string; body: Record<string, string> }[] = [];
let fonnteReply: any = { status: true };

beforeEach(() => {
  _resetPersistenceForTests();
  _resetPatientRegistryForTests();
  _resetWhatsAppGatewayForTests();
  fonnteCalls = [];
  fonnteReply = { status: true };
  process.env.FONNTE_TOKEN = 'test-token';
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    if (url.startsWith('https://api.fonnte.com/')) {
      const body: Record<string, string> = {};
      if (init?.body instanceof FormData) for (const [k, v] of init.body.entries()) body[k] = String(v);
      fonnteCalls.push({ url, body });
      const payload = url.endsWith('/device') ? { status: true, device: '6281111111111', device_status: 'connect', name: 'Bot', quota: '900' } : fonnteReply;
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(input, init);
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.FONNTE_TOKEN;
});

async function startApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => ((req as any).staff = { id: 's', username: 'perawat1', nama: 'P', roleId: 'perawat', email: '', provider: 'password' }, next()));
  registerWhatsAppGatewayRoutes(app);
  const patientsStore = [{ no_rm: 'RM-261201-0101', nama: 'Pasien Uji', no_hp: '081299990000' } as any];
  registerPatientPortalRoutes(app, { patientsStore, appointmentsStore: [], bedsStore: [] });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await realFetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json()) as any };
  };
  return { call, close: () => server.close() };
}

test('kirim teks lewat Fonnte, tercatat di log keluar', async () => {
  const { call, close } = await startApp();
  try {
    const r = await call('POST', '/api/v1/whatsapp/send', { to: '0812-3456-7890', message: 'Halo pasien', kategori: 'Pengingat kontrol' });
    assert.equal(r.status, 200);
    assert.equal(fonnteCalls[0].body.target, '6281234567890');
    assert.equal(fonnteCalls[0].body.message, 'Halo pasien');
    const log = await call('GET', '/api/v1/whatsapp/messages');
    assert.equal(log.data.messages.length, 1);
    assert.equal(log.data.messages[0].status, 'sent');
    assert.equal(log.data.messages[0].by, 'perawat1');
    assert.equal(log.data.stats.today_sent, 1);
  } finally {
    close();
  }
});

test('lampiran dokumen: wajib https, nama berkas diteruskan', async () => {
  const { call, close } = await startApp();
  try {
    assert.equal((await call('POST', '/api/v1/whatsapp/send', { to: '081234567890', message: '', mediaUrl: 'http://x/a.pdf' })).status, 400);
    const r = await call('POST', '/api/v1/whatsapp/send', {
      to: '081234567890', message: 'Surat kontrol', mediaUrl: 'https://example.com/a.pdf', mediaType: 'document', filename: 'surat.pdf',
    });
    assert.equal(r.status, 200);
    assert.equal(fonnteCalls[0].body.url, 'https://example.com/a.pdf');
    assert.equal(fonnteCalls[0].body.filename, 'surat.pdf');
    assert.equal(r.data.entry.type, 'document');
  } finally {
    close();
  }
});

test('validasi & kegagalan Fonnte dicatat jujur', async () => {
  const { call, close } = await startApp();
  try {
    assert.equal((await call('POST', '/api/v1/whatsapp/send', { to: '123', message: 'x' })).status, 400);
    assert.equal((await call('POST', '/api/v1/whatsapp/send', { to: '081234567890', message: '' })).status, 400);
    fonnteReply = { status: false, reason: 'device disconnected' };
    const r = await call('POST', '/api/v1/whatsapp/send', { to: '081234567890', message: 'x' });
    assert.equal(r.status, 502);
    assert.equal(r.data.entry.status, 'failed');
    delete process.env.FONNTE_TOKEN;
    assert.equal((await call('POST', '/api/v1/whatsapp/send', { to: '081234567890', message: 'x' })).status, 503);
  } finally {
    close();
  }
});

test('status device dari Fonnte', async () => {
  const { call, close } = await startApp();
  try {
    const r = await call('GET', '/api/v1/whatsapp/status');
    assert.equal(r.data.connected, true);
    assert.equal(r.data.device, '6281111111111');
    assert.equal(r.data.quota, '900');
  } finally {
    close();
  }
});

test('broadcast APAM: satu pasien (+WA) dan validasi', async () => {
  const { call, close } = await startApp();
  try {
    assert.equal((await call('POST', '/api/v1/patient-notifications/broadcast', { title: '', body: 'x', target: 'rm' })).status, 400);
    assert.equal((await call('POST', '/api/v1/patient-notifications/broadcast', { title: 'a', body: 'x', target: 'semua' })).status, 400);
    assert.equal((await call('POST', '/api/v1/patient-notifications/broadcast', { title: 'a', body: 'x', target: 'rm', no_rm: 'RM-999999-9999' })).status, 404);
    const r = await call('POST', '/api/v1/patient-notifications/broadcast', {
      title: 'Jadwal berubah', body: 'Poli tutup besok.', target: 'rm', no_rm: 'RM-261201-0101', whatsapp: true,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.recipients, 1);
    assert.equal(r.data.whatsapp.sent, true);
    assert.equal(fonnteCalls.at(-1)?.body.target, '6281299990000');
    const all = await call('POST', '/api/v1/patient-notifications/broadcast', { title: 'Info', body: 'Libur nasional.', target: 'all' });
    assert.equal(all.status, 200);
    assert.equal(all.data.recipients, 1);
  } finally {
    close();
  }
});

test('RBAC: GET WA bebas, kirim butuh modul terkait', () => {
  assert.equal(ruleForRequest('GET', '/api/v1/whatsapp/messages'), null);
  assert.ok(ruleForRequest('POST', '/api/v1/whatsapp/send')?.modules.includes('wa-gateway'));
  assert.ok(ruleForRequest('POST', '/api/v1/patient-notifications/broadcast'));
});

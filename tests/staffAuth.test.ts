import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createHmac, generateKeyPairSync, createSign } from 'node:crypto';
import express from 'express';
import {
  registerStaffAuth,
  hashPassword,
  verifyPassword,
  issueStaffToken,
  verifyStaffToken,
  verifyFirebaseIdToken,
  _resetStaffAuthForTests,
} from '../src/server/staffAuth.ts';
import { _resetPersistenceForTests } from '../src/server/persistence.ts';

beforeEach(() => {
  _resetPersistenceForTests();
  _resetStaffAuthForTests();
  process.env.STAFF_SESSION_SECRET = 'staff-secret-0123456789abcdef';
});

test('hash kata sandi PBKDF2 dapat diverifikasi dan menolak sandi salah', async () => {
  const h = await hashPassword('Rahasia123!');
  assert.match(h, /^pbkdf2\$100000\$/);
  assert.equal(await verifyPassword('Rahasia123!', h), true);
  assert.equal(await verifyPassword('salah', h), false);
  assert.equal(await verifyPassword('x', 'bukan-hash'), false);
});

test('token sesi staf: sah, dipalsukan, kedaluwarsa', () => {
  const who = { id: 'staff-rmik', username: 'rmik', nama: 'RMIK', roleId: 'rekam_medis', email: 'rmik@myitaru.id', provider: 'password' as const };
  const { token } = issueStaffToken(who);
  assert.equal(verifyStaffToken(token)?.roleId, 'rekam_medis');
  const [, body, sig] = token.split('.');
  const forgedBody = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), roleId: 'super_admin' })).toString('base64url');
  assert.equal(verifyStaffToken(`stf.${forgedBody}.${sig}`), null);
  assert.equal(verifyStaffToken(token, Date.now() + 13 * 3600_000), null);
});

async function startApp() {
  const audit: any[] = [];
  const app = express();
  app.use(express.json());
  registerStaffAuth(app, { audit: (e) => audit.push(e) });
  app.get('/api/v1/health', (_req, res) => res.json({ ok: true }));
  app.get('/api/v1/patients', (req, res) => res.json({ success: true, by: req.staff?.username }));
  app.post('/api/v1/patients', (_req, res) => res.status(201).json({ success: true }));
  app.post('/api/v1/billing', (_req, res) => res.status(201).json({ success: true }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Staff-Token': token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: (await res.json()) as any };
  };
  return { call, audit, base, close: () => server.close() };
}

test('API inti wajib login staf; viewer hanya baca; permintaan ubah data diaudit', async () => {
  const t = await startApp();
  try {
    assert.equal((await t.call('GET', '/api/v1/health')).status, 200);
    assert.equal((await t.call('GET', '/api/v1/patients')).status, 401);
    assert.equal((await t.call('GET', '/api/v1/patients', undefined, 'stf.palsu.token')).status, 401);

    assert.equal((await t.call('POST', '/api/staff/session/password', { username: 'rmik', password: 'salah' })).status, 401);
    const login = await t.call('POST', '/api/staff/session/password', { username: 'rmik', password: 'rmik123' });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.roleId, 'rekam_medis');
    assert.equal(login.data.user.passwordHash, undefined);
    const tok = login.data.token;

    const get = await t.call('GET', '/api/v1/patients', undefined, tok);
    assert.deepEqual([get.status, get.data.by], [200, 'rmik']);
    assert.equal((await t.call('POST', '/api/v1/patients', { nama: 'X' }, tok)).status, 201);
    await new Promise((r) => setTimeout(r, 20));
    const entry = t.audit.find((a) => a.action === 'POST /api/v1/patients');
    assert.ok(entry);
    assert.match(entry.user, /rmik/);

    // Viewer tidak boleh mengubah data
    const viewer = issueStaffToken({ id: 'g1', username: 'tamu', nama: 'Tamu', roleId: 'viewer', email: 't@x.id', provider: 'firebase' }).token;
    assert.equal((await t.call('GET', '/api/v1/patients', undefined, viewer)).status, 200);
    assert.equal((await t.call('POST', '/api/v1/patients', {}, viewer)).status, 403);
  } finally {
    t.close();
  }
});

test('API staf membatasi 180 permintaan per menit per IP', async () => {
  const t = await startApp();
  const token = issueStaffToken({
    id: 'rate-limit-user',
    username: 'rmik',
    nama: 'RMIK',
    roleId: 'rekam_medis',
    email: 'rmik@myitaru.id',
    provider: 'firebase',
  }).token;
  try {
    for (let i = 0; i < 180; i++) {
      assert.equal((await t.call('GET', '/api/v1/patients', undefined, token)).status, 200);
    }
    const limited = await t.call('GET', '/api/v1/patients', undefined, token);
    assert.equal(limited.status, 429);
    assert.equal(limited.data.code, 'STAFF_RATE_LIMITED');
  } finally {
    t.close();
  }
});

test('assertion gateway Python terikat pada method dan path serta menggantikan pemeriksaan RBAC D1', async () => {
  const t = await startApp();
  try {
    const user = {
      id: 'firebase-doctor',
      username: 'doctor',
      nama: 'Doctor',
      roleId: 'dokter',
      email: 'doctor@example.test',
      provider: 'firebase' as const,
    };
    const body = Buffer.from(JSON.stringify({
      user,
      method: 'POST',
      path: '/api/v1/billing',
      exp: Math.floor(Date.now() / 1000) + 30,
    })).toString('base64url');
    const signature = createHmac('sha256', process.env.STAFF_SESSION_SECRET!)
      .update(body)
      .digest('base64url');
    const assertion = `gwy.${body}.${signature}`;
    const authorized = await fetch(`${t.base}/api/v1/billing`, {
      method: 'POST',
      headers: { 'X-Python-Staff-Assertion': assertion },
      body: '{}',
    });
    const wrongPath = await fetch(`${t.base}/api/v1/patients`, {
      method: 'POST',
      headers: { 'X-Python-Staff-Assertion': assertion },
      body: '{}',
    });
    assert.equal(authorized.status, 201);
    assert.equal(wrongPath.status, 401);
  } finally {
    t.close();
  }
});

test('lockout setelah 5 kali gagal', async () => {
  const t = await startApp();
  try {
    for (let i = 0; i < 5; i++) await t.call('POST', '/api/staff/session/password', { username: 'kasir', password: 'x' });
    assert.equal((await t.call('POST', '/api/staff/session/password', { username: 'kasir', password: 'kasir123' })).status, 429);
  } finally {
    t.close();
  }
});

test('kelola akun: hanya admin, akun nonaktif langsung kehilangan akses, ganti sandi sendiri', async () => {
  const t = await startApp();
  try {
    const rmik = (await t.call('POST', '/api/staff/session/password', { username: 'rmik', password: 'rmik123' })).data.token;
    assert.equal((await t.call('GET', '/api/staff/users', undefined, rmik)).status, 403);

    const adm = (await t.call('POST', '/api/staff/session/password', { username: 'admin', password: 'admin123' })).data.token;
    const list = await t.call('GET', '/api/staff/users', undefined, adm);
    assert.ok(list.data.users.length >= 10);
    assert.ok(list.data.users.every((u: any) => u.passwordHash === undefined));

    assert.equal((await t.call('POST', '/api/staff/users', { username: 'baru', password: 'pendek', roleId: 'perawat' }, adm)).status, 400);
    assert.equal((await t.call('POST', '/api/staff/users', { username: 'boss', password: 'Panjang123', roleId: 'super_admin' }, adm)).status, 403);
    const created = await t.call('POST', '/api/staff/users', { username: 'ners.ani', password: 'Panjang123', roleId: 'perawat', nama: 'Ners Ani' }, adm);
    assert.equal(created.status, 201);
    const ani = (await t.call('POST', '/api/staff/session/password', { username: 'ners.ani', password: 'Panjang123' })).data;
    assert.equal(ani.mustChangePassword, true);

    // Ganti sandi sendiri
    assert.equal((await t.call('POST', '/api/staff/password', { current: 'salah', password: 'BaruSekali1' }, ani.token)).status, 400);
    assert.equal((await t.call('POST', '/api/staff/password', { current: 'Panjang123', password: 'BaruSekali1' }, ani.token)).status, 200);
    assert.equal((await t.call('POST', '/api/staff/session/password', { username: 'ners.ani', password: 'BaruSekali1' })).status, 200);

    // Nonaktifkan → token lama ditolak
    await t.call('PUT', `/api/staff/users/${created.data.user.id}`, { aktif: false }, adm);
    assert.equal((await t.call('GET', '/api/v1/patients', undefined, ani.token)).status, 401);
    assert.equal((await t.call('POST', '/api/staff/session/password', { username: 'ners.ani', password: 'BaruSekali1' })).status, 403);
  } finally {
    t.close();
  }
});

test('Firebase ID token diverifikasi dengan kunci publik Google (tanda tangan, aud, iss, exp)', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...(publicKey.export({ format: 'jwk' }) as object), kid: 'k1', alg: 'RS256', use: 'sig' };
  const make = (claims: Record<string, unknown>) => {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const sig = createSign('RSA-SHA256').update(`${h}.${p}`).sign(privateKey).toString('base64url');
    return `${h}.${p}.${sig}`;
  };
  const now = Math.floor(Date.now() / 1000);
  const good = { aud: 'collective-district-db34d', iss: 'https://securetoken.google.com/collective-district-db34d', sub: 'uid-1', email: 'dr@x.id', iat: now, exp: now + 3600 };
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [jwk] }))) as typeof fetch;
  try {
    assert.equal((await verifyFirebaseIdToken(make(good)))?.sub, 'uid-1');
    assert.equal(await verifyFirebaseIdToken(make({ ...good, aud: 'proyek-lain' })), null);
    assert.equal(await verifyFirebaseIdToken(make({ ...good, exp: now - 10 })), null);
    const t = make(good);
    assert.equal(await verifyFirebaseIdToken(t.slice(0, -4) + 'AAAA'), null);
  } finally {
    globalThis.fetch = orig;
  }
});

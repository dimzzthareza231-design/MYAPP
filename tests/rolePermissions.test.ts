import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { registerStaffAuth, issueStaffToken, _resetStaffAuthForTests } from '../src/server/staffAuth.ts';
import { _resetPersistenceForTests } from '../src/server/persistence.ts';
import { ruleForRequest, checkApiPermission, _resetRolePermissionsForTests } from '../src/server/rolePermissions.ts';
import { hasModuleAccess } from '../src/data/roles.ts';

beforeEach(() => {
  _resetPersistenceForTests();
  _resetStaffAuthForTests();
  _resetRolePermissionsForTests();
  process.env.STAFF_SESSION_SECRET = 'staff-secret-0123456789abcdef';
});

const tokenFor = (roleId: string) =>
  issueStaffToken({ id: `staff-${roleId}`, username: roleId, nama: roleId, roleId, email: `${roleId}@x.id`, provider: 'password' }).token;

test('pemetaan API → modul: batas prefix dan aturan writeOnly', () => {
  assert.deepEqual(ruleForRequest('GET', '/api/v1/audit/logs')?.modules, ['audit', 'security']);
  assert.equal(ruleForRequest('GET', '/api/v1/auditx'), null);
  assert.equal(ruleForRequest('GET', '/api/v1/inventory'), null, 'GET inventori tetap untuk semua staf');
  assert.ok(ruleForRequest('POST', '/api/v1/inventory/items'));
  assert.equal(ruleForRequest('GET', '/api/v1/patients'), null, 'API lintas modul tidak dibatasi');
});

test('override menggantikan izin bawaan role (bukan menambah)', () => {
  assert.equal(hasModuleAccess('dokter', 'rawat-jalan', {}), true);
  assert.equal(hasModuleAccess('dokter', 'rawat-jalan', { dokter: ['kasir'] }), false);
  assert.equal(hasModuleAccess('dokter', 'kasir', { dokter: ['kasir'] }), true);
  assert.equal(hasModuleAccess('dokter', 'dashboard', { dokter: [] }), true, 'modul umum selalu terbuka');
  assert.equal(hasModuleAccess('super_admin', 'backup', { super_admin: [] }), true);
  assert.equal(hasModuleAccess('role_palsu', 'kasir', { role_palsu: ['kasir'] }), false);
  assert.equal(checkApiPermission('super_admin', 'GET', '/api/v1/backup'), null);
});

async function startApp() {
  const app = express();
  app.use(express.json());
  registerStaffAuth(app, { audit: () => {} });
  app.get('/api/v1/billing', (_req, res) => res.json({ success: true }));
  app.get('/api/v1/patients', (_req, res) => res.json({ success: true }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, roleId: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Staff-Token': tokenFor(roleId) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json()) as any };
  };
  return { server, call };
}

test('server menegakkan izin modul dan admin bisa mengubahnya', async () => {
  const { server, call } = await startApp();
  try {
    let r = await call('GET', '/api/v1/billing', 'dokter');
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'MODULE_FORBIDDEN');
    assert.equal((await call('GET', '/api/v1/billing', 'kasir')).status, 200);
    assert.equal((await call('GET', '/api/v1/patients', 'dokter')).status, 200);

    // bukan admin tidak boleh mengubah matriks
    assert.equal((await call('PUT', '/api/staff/permissions/dokter', 'dokter', { modules: ['kasir'] })).status, 403);
    // validasi
    assert.equal((await call('PUT', '/api/staff/permissions/dokter', 'admin', { modules: ['modul-palsu'] })).status, 400);
    assert.equal((await call('PUT', '/api/staff/permissions/super_admin', 'admin', { modules: [] })).status, 400);
    assert.equal((await call('PUT', '/api/staff/permissions/tidak_ada', 'admin', { modules: [] })).status, 404);

    r = await call('PUT', '/api/staff/permissions/dokter', 'admin', { modules: ['rawat-jalan', 'kasir', 'dashboard'] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.modules, ['kasir', 'rawat-jalan']);
    assert.equal((await call('GET', '/api/v1/billing', 'dokter')).status, 200);

    r = await call('GET', '/api/staff/permissions', 'dokter');
    assert.deepEqual(r.data.overrides, { dokter: ['kasir', 'rawat-jalan'] });
    assert.deepEqual(r.data.modules, ['kasir', 'rawat-jalan']);

    r = await call('DELETE', '/api/staff/permissions/dokter', 'admin');
    assert.equal(r.status, 200);
    assert.ok(r.data.modules.includes('rawat-jalan'));
    assert.equal((await call('GET', '/api/v1/billing', 'dokter')).status, 403);
  } finally {
    server.close();
  }
});

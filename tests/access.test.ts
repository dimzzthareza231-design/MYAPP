import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowed, siteOf } from '../cloudflare/app/access.ts';

test('domain dipetakan ke aplikasi yang benar', () => {
  assert.equal(siteOf('myitaru.my.id'), 'publik');
  assert.equal(siteOf('app.myitaru.my.id'), 'inti');
  assert.equal(siteOf('karyawan.myitaru.my.id'), 'karyawan');
  assert.equal(siteOf('db-publik.myitaru.my.id'), 'publik');
  assert.equal(siteOf('db-inti.myitaru.my.id'), 'inti');
  assert.equal(siteOf('db-karyawan.myitaru.my.id'), 'karyawan');
});

test('web publik tidak bisa membuka halaman & API aplikasi inti/karyawan', () => {
  for (const path of ['/staff/login', '/dashboard', '/modul/rekam-medis', '/portal-karyawan', '/app', '/karyawan/mobile']) {
    assert.equal(isAllowed('publik', path), false, path);
  }
  for (const path of ['/api/v1/patients', '/api/ai/copilot', '/api/gateway/auth/login', '/api/vclaim/peserta']) {
    assert.equal(isAllowed('publik', path), false, path);
  }
  assert.equal(isAllowed('publik', '/assets/PrivateRoutes-AbC123.js'), false);
});

test('web publik tetap bisa membuka halaman & API publik', () => {
  for (const path of ['/', '/portal', '/mobile', '/mobile/jadwal', '/verify/MYT-LAB-1-AAAAA', '/assets/index-x.js', '/manifest.webmanifest']) {
    assert.equal(isAllowed('publik', path), true, path);
  }
  assert.equal(isAllowed('publik', '/api/public/hospital-catalog'), true);
  assert.equal(isAllowed('publik', '/api/patient/verify'), true);
});

test('aplikasi inti dan karyawan saling terpisah', () => {
  assert.equal(isAllowed('inti', '/staff/login'), true);
  assert.equal(isAllowed('inti', '/api/v1/patients'), true);
  assert.equal(isAllowed('inti', '/portal-karyawan'), false);
  assert.equal(isAllowed('inti', '/api/gateway/auth/login'), false);
  assert.equal(isAllowed('karyawan', '/portal-karyawan'), true);
  assert.equal(isAllowed('karyawan', '/api/gateway/bootstrap'), true);
  assert.equal(isAllowed('karyawan', '/dashboard'), false);
  assert.equal(isAllowed('karyawan', '/api/v1/patients'), false);
  assert.equal(isAllowed('karyawan', '/assets/PrivateRoutes-AbC123.js'), true);
});

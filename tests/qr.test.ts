import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeVerificationCode,
  verifyVerificationCode,
  buildVerifyUrl,
  documentQr,
  parseQrPayload,
  buildPatientRmUrl,
} from '../src/utils/qr.ts';

test('kode verifikasi deterministik dan valid', () => {
  const a = makeVerificationCode('LAB', 'LAB-2026-001');
  assert.equal(a, makeVerificationCode('LAB', 'lab 2026 001'));
  assert.match(a, /^MYT-LAB-LAB2026001-[A-Z0-9]{5}$/);
  const r = verifyVerificationCode(a);
  assert.equal(r.valid, true);
  assert.equal(r.type, 'LAB');
  assert.equal(r.typeLabel, 'Hasil Laboratorium');
});

test('kode salah ketik atau jenis asing ditolak', () => {
  const code = makeVerificationCode('KWT', 'INV-9');
  const tampered = code.replace('INV9', 'INV8');
  assert.equal(verifyVerificationCode(tampered).valid, false);
  assert.equal(verifyVerificationCode('MYT-XYZ-1-AAAAA').valid, false);
  assert.equal(verifyVerificationCode('bukan kode').valid, false);
});

test('URL verifikasi memakai origin yang diberikan', () => {
  const { code, url } = documentQr('RAD', 'R-1', 'https://myitaru.my.id');
  assert.equal(url, `https://myitaru.my.id/verify/${code}`);
  assert.equal(buildVerifyUrl('X', 'https://a.b'), 'https://a.b/verify/X');
});

test('parser mengenali URL verifikasi & kode polos', () => {
  const code = makeVerificationCode('DOC', 'D1');
  assert.deepEqual(parseQrPayload(`https://myitaru.my.id/verify/${code}`), { kind: 'verify', value: code });
  assert.deepEqual(parseQrPayload(code.toLowerCase()), { kind: 'verify', value: code });
});

test('parser mengenali No. RM dari URL, JSON, skema, dan teks', () => {
  assert.deepEqual(parseQrPayload(buildPatientRmUrl('RM-001', 'https://x.id')), { kind: 'rm', value: 'RM-001' });
  assert.deepEqual(parseQrPayload('{"no_rm":"RM-002"}'), { kind: 'rm', value: 'RM-002' });
  assert.deepEqual(parseQrPayload('MYITARU:RM:RM-003'), { kind: 'rm', value: 'RM-003' });
  assert.deepEqual(parseQrPayload(' RM-004 '), { kind: 'rm', value: 'RM-004' });
});

test('URL tanpa RM tidak disalahartikan sebagai No. RM', () => {
  assert.equal(parseQrPayload('https://example.com/halaman').kind, 'unknown');
  assert.equal(parseQrPayload('').kind, 'unknown');
});

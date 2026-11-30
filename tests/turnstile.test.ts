import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyTurnstile, turnstileSecret } from '../src/server/turnstile.ts';

test('tanpa secret asli verifikasi tidak dipaksakan', async () => {
  delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
  assert.deepEqual(await verifyTurnstile(''), { success: true, enforced: false });
  process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY = '1x0000000000000000000000000000000AA';
  assert.equal(turnstileSecret(), null);
  delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
});

test('dengan secret asli, token kosong / ditolak / error jaringan = gagal', async () => {
  process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY = '0x4AAAAAAA-real-secret';
  const orig = globalThis.fetch;
  try {
    assert.equal((await verifyTurnstile('')).success, false);
    globalThis.fetch = (async () => new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }))) as typeof fetch;
    const r = await verifyTurnstile('CF_TURNSTILE_DEMO_PASS_1');
    assert.deepEqual([r.success, r.enforced, r.errorCodes], [false, true, ['invalid-input-response']]);
    globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    assert.equal((await verifyTurnstile('tok')).success, false);
    let sent: URLSearchParams | undefined;
    globalThis.fetch = (async (_u: string, init: any) => { sent = init.body; return new Response(JSON.stringify({ success: true })); }) as typeof fetch;
    assert.equal((await verifyTurnstile('tok', '1.2.3.4')).success, true);
    assert.equal(sent?.get('secret'), '0x4AAAAAAA-real-secret');
    assert.equal(sent?.get('remoteip'), '1.2.3.4');
  } finally {
    globalThis.fetch = orig;
    delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
  }
});

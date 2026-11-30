import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { checkPrescription, strengthMg, unitsPerDay, classesOf } from '../src/server/clinicalSafety.ts';
import { registerClinicalAgentRoutes } from '../src/server/clinicalAgentRoutes.ts';
import { _resetPersistenceForTests } from '../src/server/persistence.ts';

beforeEach(() => {
  _resetPersistenceForTests();
  delete process.env.GEMINI_API_KEY;
});

const kinds = (alerts: ReturnType<typeof checkPrescription>) => alerts.map((a) => `${a.level}:${a.kategori}`);

test('parser kekuatan & frekuensi', () => {
  assert.equal(strengthMg('Paracetamol 500mg'), 500);
  assert.equal(strengthMg('Amoxicillin 0,5 g'), 500);
  assert.equal(unitsPerDay('3 x 1 tablet sesudah makan'), 3);
  assert.equal(unitsPerDay('3x2'), 6);
  assert.equal(unitsPerDay('2 x ½ tab'), 1);
  assert.deepEqual(classesOf('Asam Mefenamat 500 mg'), ['nsaid']);
});

test('alergi penisilin: amoksisilin kontraindikasi, sefalosporin reaksi silang', () => {
  const a = checkPrescription({ obat: [{ name: 'Amoxicillin 500mg', rules: '3x1' }, { name: 'Cefadroxil 500mg', rules: '2x1' }], alergi: 'Penisilin (ruam)' });
  assert.deepEqual(kinds(a), ['kontraindikasi:alergi', 'moderat:alergi']);
});

test('"tidak ada alergi" tidak memicu peringatan alergi', () => {
  assert.equal(checkPrescription({ obat: [{ name: 'Amoxicillin 500mg' }], alergi: 'Tidak ada riwayat alergi obat.' }).length, 0);
});

test('interaksi penting & duplikasi', () => {
  assert.deepEqual(kinds(checkPrescription({ obat: [{ name: 'Sildenafil 50mg' }, { name: 'ISDN 5mg' }] })), ['kontraindikasi:interaksi']);
  assert.ok(kinds(checkPrescription({ obat: [{ name: 'Warfarin 2mg' }, { name: 'Ibuprofen 400mg' }] })).includes('mayor:interaksi'));
  assert.ok(kinds(checkPrescription({ obat: [{ name: 'Simvastatin 20mg' }, { name: 'Clarithromycin 500mg' }] })).includes('mayor:interaksi'));
  assert.ok(kinds(checkPrescription({ obat: [{ name: 'Ibuprofen 400mg' }, { name: 'Asam mefenamat 500mg' }] })).includes('mayor:duplikasi'));
  assert.equal(checkPrescription({ obat: [{ name: 'Paracetamol 500mg', rules: '3x1' }, { name: 'Vitamin B kompleks' }] }).length, 0);
});

test('dosis harian maksimum dewasa & anak per kg', () => {
  const adult = checkPrescription({ obat: [{ name: 'Paracetamol 1000mg', rules: '5 x 1' }], usia_tahun: 30 });
  assert.equal(adult[0].kategori, 'dosis');
  assert.match(adult[0].pesan, /5000 mg\/hari/);
  const child = checkPrescription({ obat: [{ name: 'Paracetamol 500mg', rules: '3 x 1' }], usia_tahun: 4, berat_kg: 15 });
  assert.match(child[0].pesan, /batas anak 75 mg\/kg/);
  assert.equal(checkPrescription({ obat: [{ name: 'Paracetamol 120mg', rules: '3 x 1' }], usia_tahun: 4, berat_kg: 15 }).length, 0);
  assert.equal(checkPrescription({ obat: [{ name: 'Paracetamol 120mg', rules: '3x1' }], usia_tahun: 4 })[0].level, 'info');
});

async function startApp() {
  const audit: any[] = [];
  const app = express();
  app.use(express.json());
  registerClinicalAgentRoutes(app, { audit: (e) => audit.push(e) });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, body: unknown) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: (await res.json()) as any };
  };
  return { call, audit, close: () => server.close() };
}

const TRANSCRIPT = 'Pasien laki-laki 30 tahun batuk berdahak 3 hari, demam. Tenggorokan hiperemis. Diagnosis faringitis akut. Beri paracetamol 500 mg 3x1.';

test('Scribe tanpa AI: 503 jujur, tidak mengarang draf', async () => {
  const t = await startApp();
  try {
    const r = await t.call('/api/v1/scribe/draft', { transcript: TRANSCRIPT });
    assert.equal(r.status, 503);
    assert.equal(r.data.draft, undefined);
  } finally {
    t.close();
  }
});

test('Scribe dengan Gemini: draf disaring (ICD valid saja), keputusan dokter diaudit', async () => {
  process.env.GEMINI_API_KEY = 'test-key';
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: any, init?: any) => {
    if (String(url).includes('generativelanguage')) {
      const text = JSON.stringify({
        soap: { s: 'Batuk berdahak 3 hari, demam', o: 'Tenggorokan hiperemis', a: 'Faringitis akut', p: '-' },
        icd10: [{ code: 'J02.9', description: 'Faringitis akut' }, { code: 'bukan-kode', description: 'x' }],
        obat_disebut: ['Paracetamol 500 mg 3x1'],
        data_belum_ada: ['tanda vital'],
      });
      return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] }), { headers: { 'Content-Type': 'application/json' } });
    }
    return orig(url, init);
  }) as typeof fetch;
  const t = await startApp();
  try {
    const r = await t.call('/api/v1/scribe/draft', { transcript: TRANSCRIPT, no_rm: 'RM-1' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.draft.icd10.map((x: any) => x.code), ['J02.9']);
    assert.deepEqual(r.data.draft.data_belum_ada, ['tanda vital']);
    const d = await t.call(`/api/v1/scribe/${r.data.draft_id}/decision`, { action: 'approve', final: { a: 'Faringitis akut bakterial' } });
    assert.deepEqual([d.data.status, d.data.edited], ['disetujui', true]);
    assert.equal((await t.call(`/api/v1/scribe/${r.data.draft_id}/decision`, { action: 'reject' })).status, 409);
    assert.equal(t.audit[0].action, 'AI_SCRIBE_APPROVED');
  } finally {
    globalThis.fetch = orig;
    t.close();
  }
});

test('endpoint safety: peringatan berat wajib konfirmasi; konfirmasi butuh alasan & diaudit', async () => {
  const t = await startApp();
  try {
    const c = await t.call('/api/v1/safety/check', { obat: [{ name: 'Amoxicillin 500mg', rules: '3x1' }], alergi: 'amoxicillin' });
    assert.equal(c.data.alerts[0].wajib_konfirmasi, true);
    assert.equal((await t.call('/api/v1/safety/acknowledge', { alerts: c.data.alerts, reason: '' })).status, 400);
    const ack = await t.call('/api/v1/safety/acknowledge', { no_rm: 'RM-1', alerts: c.data.alerts, reason: 'Uji kulit negatif, manfaat lebih besar' });
    assert.equal(ack.status, 200);
    assert.equal(t.audit.at(-1).action, 'SAFETY_ALERT_OVERRIDE');
  } finally {
    t.close();
  }
});

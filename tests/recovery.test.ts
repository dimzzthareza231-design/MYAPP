import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { assessReport, generateGuide, templateGuide } from '../src/server/recoveryAgent.ts';
import { runDueReminders, _resetRecoveryForTests } from '../src/server/recoveryRoutes.ts';
import { registerPatientPortalRoutes, type ServerPatientRecord, type ServerAppointmentRecord } from '../src/server/patientPortalService.ts';
import { _resetPersistenceForTests } from '../src/server/persistence.ts';
import { _resetPatientRegistryForTests } from '../src/server/patientRegistry.ts';

beforeEach(() => {
  _resetPersistenceForTests();
  _resetPatientRegistryForTests();
  _resetRecoveryForTests();
  delete process.env.GEMINI_API_KEY;
  delete process.env.FONNTE_TOKEN;
  delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
});

test('aturan eskalasi laporan pemulihan', () => {
  assert.equal(assessReport({ kondisi: 'membaik', skala: 2, efek_samping: ['Mual'], catatan: 'sudah enakan' }).perlu_perhatian, false);
  assert.equal(assessReport({ kondisi: 'memburuk', skala: 3, efek_samping: [], catatan: '' }).urgensi, 'tinggi');
  assert.equal(assessReport({ kondisi: 'sama', skala: 8, efek_samping: [], catatan: '' }).perlu_perhatian, true);
  assert.match(assessReport({ kondisi: 'sama', skala: 3, efek_samping: ['Ruam / gatal'], catatan: '' }).alasan[0], /Efek samping/);
  const d = assessReport({ kondisi: 'sama', skala: 4, efek_samping: [], catatan: 'tadi malam sesak napas berat' });
  assert.equal(d.urgensi, 'darurat');
  assert.match(d.pesan_pasien, /119/);
});

test('panduan pulang: AI tidak boleh menambah obat; tanpa AI pakai template', async () => {
  const src = { diagnosis: 'Faringitis akut', instruksi: 'Banyak minum', kontrol: '1 minggu', obat: [{ name: 'Amoxicillin 500mg', dose: '1 tab', frequency: '3x1' }] };
  assert.equal((await generateGuide(src, false)).aturan_obat[0].cara, '1 tab, 3x1');
  process.env.GEMINI_API_KEY = 'test-key';
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => {
    const text = JSON.stringify({ ringkasan: 'Tenggorokan Anda meradang.', aturan_obat: [{ obat: 'Amoxicillin 500mg', cara: 'Minum 3 kali sehari' }, { obat: 'Vitamin C', cara: 'tambahan' }], kontrol: '1 minggu lagi' });
    return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] }), { headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  try {
    const g = await generateGuide(src, true);
    assert.equal(g.ai_generated, true);
    assert.equal(g.ringkasan, 'Tenggorokan Anda meradang.');
    assert.deepEqual(g.aturan_obat.map((x) => x.obat), ['Amoxicillin 500mg']); // Vitamin C dibuang
  } finally {
    globalThis.fetch = orig;
  }
  assert.ok(templateGuide({ obat: [] }).tanda_waspada.length >= 3);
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
  const reg = await call('POST', '/api/patient/register', { nama: 'Rudi', tanggal_lahir: '1985-05-05', no_hp: '081266667777' });
  const kemarin = new Date(Date.now() + 7 * 3600_000 - 86400_000).toISOString().slice(0, 10);
  await call('POST', '/api/patient/appointments', { no_rm: reg.data.profile.no_rm, tanggal_lahir: '1985-05-05', poli_nama: 'Poli Umum', dokter_nama: 'dr. Uji', tanggal: kemarin }, reg.data.token);
  return { call, token: reg.data.token, close: () => server.close() };
}

test('alur: lapor stabil (tanpa eskalasi) → lapor memburuk → checkpoint dokter → balasan terlihat pasien', async () => {
  const t = await startApp();
  try {
    const rec = await t.call('GET', '/api/patient/recovery', undefined, t.token);
    assert.equal(rec.data.visits.length, 1);
    const vid = rec.data.visits[0].id;
    assert.equal((await t.call('POST', '/api/patient/recovery/guide', { appointment_id: vid }, t.token)).status, 200);

    const stable = await t.call('POST', '/api/patient/recovery/report', { appointment_id: vid, kondisi: 'membaik', skala: 2, catatan: 'sudah membaik' }, t.token);
    assert.equal(stable.data.report.perlu_perhatian, false);
    await t.call('POST', `/api/patient/recovery/report/${stable.data.report.id}/confirm`, {}, t.token);
    assert.equal((await t.call('GET', '/api/v1/checkpoints')).data.total_open, 0);

    const bad = await t.call('POST', '/api/patient/recovery/report', { appointment_id: vid, kondisi: 'memburuk', skala: 8, efek_samping: ['Ruam / gatal'], catatan: 'muncul ruam merah' }, t.token);
    assert.equal(bad.data.report.perlu_perhatian, true);
    await t.call('POST', `/api/patient/recovery/report/${bad.data.report.id}/confirm`, { ringkasan: 'Ruam setelah minum obat, keluhan memberat' }, t.token);

    const inbox = await t.call('GET', '/api/v1/checkpoints');
    assert.equal(inbox.data.total_open, 1);
    const cp = inbox.data.checkpoints[0];
    assert.equal(cp.type, 'post_visit_report');
    assert.equal(cp.report.ringkasan, 'Ruam setelah minum obat, keluhan memberat');
    assert.equal((await t.call('POST', `/api/v1/checkpoints/${cp.id}/resolve`, { action: 'edukasi' })).status, 400);
    assert.equal((await t.call('POST', `/api/v1/checkpoints/${cp.id}/resolve`, { action: 'kontrol', note: 'Datang ke poli besok jam 9' })).status, 200);

    const after = await t.call('GET', '/api/patient/recovery', undefined, t.token);
    const balasan = after.data.reports.find((r: any) => r.id === bad.data.report.id).balasan;
    assert.deepEqual([balasan.aksi, balasan.catatan], ['kontrol', 'Datang ke poli besok jam 9']);
  } finally {
    t.close();
  }
});

test('pengingat obat: validasi, kirim sekali per slot, dilewati bila sudah diminum', async () => {
  const t = await startApp();
  process.env.FONNTE_TOKEN = 'tok';
  const orig = globalThis.fetch;
  const sent: string[] = [];
  try {
    assert.equal((await t.call('POST', '/api/patient/reminders', { obat: 'Amoxicillin', jam: ['25:00'] }, t.token)).status, 400);
    const r = await t.call('POST', '/api/patient/reminders', { obat: 'Amoxicillin 500mg', dosis: '1 tab', jam: ['08:00', '20:00'] }, t.token);
    assert.equal(r.status, 201);

    globalThis.fetch = (async (url: any, init?: any) => {
      if (String(url).includes('fonnte')) {
        sent.push(String((init.body as FormData).get('message')));
        return new Response(JSON.stringify({ status: true }));
      }
      return orig(url, init);
    }) as typeof fetch;
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const at = (hhmm: string) => Date.parse(`${today}T${hhmm}:00+07:00`);

    assert.deepEqual(await runDueReminders(at('07:55')), { sent: 0, skipped: 0 });
    assert.deepEqual(await runDueReminders(at('08:05')), { sent: 1, skipped: 0 });
    assert.deepEqual(await runDueReminders(at('08:15')), { sent: 0, skipped: 0 }); // tidak dikirim ulang
    assert.match(sent[0], /Amoxicillin 500mg/);

    globalThis.fetch = orig;
    await t.call('POST', `/api/patient/reminders/${r.data.reminder.id}/taken`, { jam: '20:00' }, t.token);
    globalThis.fetch = (async (url: any, init?: any) => (String(url).includes('fonnte') ? (sent.push('x'), new Response('{"status":true}')) : orig(url, init))) as typeof fetch;
    assert.deepEqual(await runDueReminders(at('20:05')), { sent: 0, skipped: 0 }); // sudah diminum
  } finally {
    globalThis.fetch = orig;
    t.close();
  }
});

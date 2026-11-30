import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { detectRedFlags, DEFAULT_QUESTIONS, applyBriefEdits, templateBrief } from '../src/server/intakeAgent.ts';
import { registerPatientPortalRoutes, type ServerPatientRecord, type ServerAppointmentRecord } from '../src/server/patientPortalService.ts';
import { _resetPersistenceForTests } from '../src/server/persistence.ts';
import { _resetPatientRegistryForTests } from '../src/server/patientRegistry.ts';
import { createCheckinToken } from '../src/server/checkinToken.ts';

beforeEach(() => {
  _resetPersistenceForTests();
  _resetPatientRegistryForTests();
  delete process.env.GEMINI_API_KEY;
  delete process.env.FONNTE_TOKEN;
  delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
});

test('tanda bahaya dideteksi aturan tetap, keluhan biasa tidak', () => {
  assert.deepEqual(detectRedFlags('Dada terasa berat sejak pagi').map((r) => r.kode), ['NYERI_DADA']);
  assert.deepEqual(detectRedFlags('anak saya kejang', 'bibir kebiruan').map((r) => r.kode).sort(), ['KEJANG', 'SIANOSIS']);
  assert.equal(detectRedFlags('wajah mencong dan bicara pelo')[0].kode, 'STROKE');
  assert.equal(detectRedFlags('Batuk pilek sejak 3 hari, demam ringan').length, 0);
  assert.equal(detectRedFlags('Kontrol gula darah rutin').length, 0);
});

test('koreksi pasien hanya mengubah kolom brief yang dikenal', () => {
  const b = templateBrief('Batuk', [{ q: 'Sejak kapan?', a: '3 hari' }], 'Paracetamol', '');
  const e = applyBriefEdits(b, { durasi: '4 hari', gejala_penyerta: 'demam, pilek', diagnosis: 'Flu', hack: 1 });
  assert.equal(e.durasi, '4 hari');
  assert.deepEqual(e.gejala_penyerta, ['demam', 'pilek']);
  assert.equal((e as any).diagnosis, undefined);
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
  const reg = await call('POST', '/api/patient/register', { nama: 'Dewi', tanggal_lahir: '1990-02-02', no_hp: '081211112222' });
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  await call('POST', '/api/patient/appointments', { no_rm: reg.data.profile.no_rm, tanggal_lahir: '1990-02-02', poli_nama: 'Poli Umum', dokter_nama: 'dr. Uji', tanggal: today }, reg.data.token);
  const apt = (await call('GET', '/api/patient/appointments', undefined, reg.data.token)).data.appointments[0];
  return { call, token: reg.data.token, rm: reg.data.profile.no_rm, apt, close: () => server.close() };
}

test('alur tanpa AI: pertanyaan baku → draf → koreksi & kirim → checkpoint staf → ditinjau → tampil di check-in', async () => {
  const t = await startApp();
  try {
    assert.equal((await t.call('POST', '/api/patient/intake/start', { appointment_id: t.apt.id, keluhan: 'Batuk' })).status, 401);
    const start = await t.call('POST', '/api/patient/intake/start', { appointment_id: t.apt.id, keluhan: 'Batuk berdahak dan pilek', consent_ai: true }, t.token);
    assert.equal(start.status, 200);
    assert.deepEqual(start.data.intake.questions, DEFAULT_QUESTIONS); // tanpa GEMINI_API_KEY → baku
    assert.equal(start.data.intake.ai_generated, false);

    const id = start.data.intake.id;
    const draft = await t.call('POST', `/api/patient/intake/${id}/answers`, { answers: ['3 hari', 'tetap', 'demam ringan', 'OBH', 'tidak ada'], obat: 'OBH sirup' }, t.token);
    assert.equal(draft.data.intake.status, 'draf');
    assert.equal(draft.data.intake.brief.durasi, '3 hari');
    assert.equal(draft.data.intake.red_flags.length, 0);

    const sent = await t.call('POST', `/api/patient/intake/${id}/confirm`, { edits: { durasi: '4 hari' } }, t.token);
    assert.equal(sent.data.intake.status, 'dikirim');
    assert.equal(sent.data.intake.brief.durasi, '4 hari');
    assert.equal((await t.call('POST', `/api/patient/intake/${id}/confirm`, {}, t.token)).status, 409);

    const inbox = await t.call('GET', '/api/v1/checkpoints');
    assert.equal(inbox.data.total_open, 1);
    const cp = inbox.data.checkpoints[0];
    assert.equal(cp.urgency, 'normal');
    assert.equal(cp.edited_by_patient, true);
    assert.equal(cp.brief.durasi, '4 hari');

    assert.equal((await t.call('POST', `/api/v1/checkpoints/${cp.id}/resolve`, { action: 'approve', note: 'oke' })).status, 200);
    assert.equal((await t.call('GET', '/api/v1/checkpoints')).data.total_open, 0);
    assert.equal((await t.call('GET', `/api/patient/intake?appointment_id=${t.apt.id}`, undefined, t.token)).data.intake.reviewed, true);

    const { token: qr } = createCheckinToken(t.rm);
    const v = await t.call('POST', '/api/v1/checkin/verify', { qr });
    assert.equal(v.data.today[0].pre_visit.brief.durasi, '4 hari');
    assert.ok(v.data.today[0].pre_visit.reviewed_by);
  } finally {
    t.close();
  }
});

test('tanda bahaya: pesan IGD/119 ke pasien dan checkpoint darurat hanya untuk dokter/perawat', async () => {
  const t = await startApp();
  try {
    const start = await t.call('POST', '/api/patient/intake/start', { appointment_id: t.apt.id, keluhan: 'Nyeri dada kiri menjalar ke lengan' }, t.token);
    assert.equal(start.data.intake.red_flags[0].kode, 'NYERI_DADA');
    assert.match(start.data.intake.red_flag_message, /119/);
    const id = start.data.intake.id;
    await t.call('POST', `/api/patient/intake/${id}/answers`, { answers: ['1 jam'] }, t.token);
    await t.call('POST', `/api/patient/intake/${id}/confirm`, {}, t.token);
    const cp = (await t.call('GET', '/api/v1/checkpoints')).data.checkpoints[0];
    assert.equal(cp.urgency, 'darurat');
    assert.deepEqual(cp.roles, ['dokter', 'perawat']);
  } finally {
    t.close();
  }
});

test('dengan persetujuan + Gemini: pertanyaan & ringkasan dari AI, tanpa persetujuan tidak memanggil AI', async () => {
  process.env.GEMINI_API_KEY = 'test-key';
  const t = await startApp();
  const orig = globalThis.fetch;
  let aiCalls = 0;
  globalThis.fetch = (async (url: any, init?: any) => {
    if (String(url).includes('generativelanguage')) {
      aiCalls++;
      const prompt = String(init?.body || '');
      const text = prompt.includes('pertanyaan lanjutan')
        ? JSON.stringify({ questions: ['Sejak kapan batuknya?', 'Apakah dahaknya berwarna?', 'Apakah ada demam?'] })
        : JSON.stringify({ keluhan_utama: 'Batuk berdahak', durasi: '3 hari', gejala_penyerta: ['demam'], obat_dikonsumsi: ['OBH'], alergi_dilaporkan: '-', riwayat_relevan: '-', pertanyaan_pasien: '-', ringkasan_pasien: 'Anda batuk berdahak 3 hari disertai demam.' });
      return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] }), { headers: { 'Content-Type': 'application/json' } });
    }
    return orig(url, init);
  }) as typeof fetch;
  try {
    const noConsent = await t.call('POST', '/api/patient/intake/start', { appointment_id: t.apt.id, keluhan: 'Batuk', consent_ai: false }, t.token);
    assert.deepEqual(noConsent.data.intake.questions, DEFAULT_QUESTIONS);
    assert.equal(aiCalls, 0);

    const start = await t.call('POST', '/api/patient/intake/start', { appointment_id: t.apt.id, keluhan: 'Batuk berdahak', consent_ai: true }, t.token);
    assert.equal(start.data.intake.questions[1], 'Apakah dahaknya berwarna?');
    assert.equal(start.data.intake.ai_generated, true);
    const draft = await t.call('POST', `/api/patient/intake/${start.data.intake.id}/answers`, { answers: ['3 hari', 'kuning', 'ya'] }, t.token);
    assert.equal(draft.data.intake.brief.ringkasan_pasien, 'Anda batuk berdahak 3 hari disertai demam.');
    assert.equal(draft.data.intake.ai_generated, true);
    assert.equal(aiCalls, 2);
  } finally {
    globalThis.fetch = orig;
    delete process.env.GEMINI_API_KEY;
    t.close();
  }
});

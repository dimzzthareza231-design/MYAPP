/**
 * Clinical Scribe & Safety (aplikasi inti) dengan Checkpoint Inti 1 (dokter).
 *
 * POST /api/v1/scribe/draft            → draf SOAP + saran ICD-10 dari transkrip (Gemini). Tanpa AI: 503, isi manual.
 * POST /api/v1/scribe/:id/decision     → dokter menyetujui (dengan/tanpa koreksi) atau menolak draf.
 * POST /api/v1/safety/check            → peringatan resep dari aturan tetap (alergi, interaksi, duplikasi, dosis).
 * POST /api/v1/safety/acknowledge      → dokter mengonfirmasi peringatan berat dengan alasan (dicatat ke audit).
 */
import type express from 'express';
import { persistArray } from './persistence';
import { executeResilientGemini, parseSafeJson } from './aiIntelligenceEngine';
import { checkPrescription, requiresAcknowledgement, type SafetyAlert } from './clinicalSafety';

export interface ScribeDraft {
  id: string;
  no_rm: string;
  visit_id: string;
  status: 'draf' | 'disetujui' | 'ditolak';
  model: string;
  draft: SoapDraft;
  final: SoapDraft | null;
  edited: boolean;
  created_by: string;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
}

export interface SoapDraft {
  s: string;
  o: string;
  a: string;
  p: string;
  icd10: Array<{ code: string; description: string }>;
  obat_disebut: string[];
  data_belum_ada: string[];
}

interface SafetyAck {
  id: string;
  no_rm: string;
  visit_id: string;
  alerts: Array<{ id: string; level: string; pesan: string }>;
  reason: string;
  by: string;
  at: string;
}

type AuditFn = (entry: { user: string; role: string; action: string; module: string; ip: string; status: 'SUCCESS' | 'FAILED' | 'WARNING'; details: string }) => void;

const text = (v: unknown, max = 4000) => String(v ?? '').trim().slice(0, max);
const strList = (v: unknown, max = 10) => (Array.isArray(v) ? v : []).map((x) => text(x, 160)).filter(Boolean).slice(0, max);

const SCRIBE_SYSTEM = [
  'Anda adalah clinical scribe untuk dokter di klinik MYITARU (Indonesia).',
  'Ubah transkrip pemeriksaan menjadi draf SOAP berbahasa Indonesia. Gunakan HANYA informasi yang ada di transkrip.',
  'Jangan mengarang tanda vital, hasil pemeriksaan, hasil lab, atau obat. Bila tidak disebut, tulis "-" dan catat di data_belum_ada.',
  'Saran ICD-10 hanya untuk diagnosis yang disebut atau jelas dari transkrip; ini draf untuk ditinjau dokter, bukan diagnosis final.',
  'Jawab hanya JSON.',
].join(' ');

function sanitizeDraft(p: any): SoapDraft | null {
  if (!p || typeof p !== 'object') return null;
  const soap = p.soap && typeof p.soap === 'object' ? p.soap : p;
  const draft: SoapDraft = {
    s: text(soap.s ?? soap.subjective, 2000),
    o: text(soap.o ?? soap.objective, 2000),
    a: text(soap.a ?? soap.assessment, 1000),
    p: text(soap.p ?? soap.plan, 2000),
    icd10: (Array.isArray(p.icd10) ? p.icd10 : [])
      .map((x: any) => ({ code: text(x?.code ?? x?.kode, 10).toUpperCase(), description: text(x?.description ?? x?.deskripsi, 160) }))
      .filter((x: { code: string }) => /^[A-Z]\d{2}(\.\d{1,2})?$/.test(x.code))
      .slice(0, 5),
    obat_disebut: strList(p.obat_disebut),
    data_belum_ada: strList(p.data_belum_ada),
  };
  return draft.s || draft.a ? draft : null;
}

export function registerClinicalAgentRoutes(app: express.Express, opts: { audit?: AuditFn } = {}) {
  const drafts = persistArray<ScribeDraft>('inti.scribeDrafts', 'inti', [], 1000);
  const acks = persistArray<SafetyAck>('inti.safetyAcks', 'inti', [], 2000);
  const who = (req: express.Request) => (req.staff ? `${req.staff.nama} (${req.staff.username})` : 'Dokter');
  const role = (req: express.Request) => req.staff?.roleId || '-';
  const ip = (req: express.Request) => String(req.headers['cf-connecting-ip'] || req.ip || '-');

  app.post('/api/v1/scribe/draft', async (req, res) => {
    const transcript = text(req.body?.transcript, 8000);
    if (transcript.length < 20) return res.status(400).json({ success: false, message: 'Transkrip terlalu pendek untuk disusun menjadi SOAP.' });
    const prompt = [
      `Transkrip pemeriksaan:\n"""${transcript}"""`,
      'Format JSON: {"soap": {"s": "", "o": "", "a": "", "p": ""}, "icd10": [{"code": "J06.9", "description": ""}],',
      '"obat_disebut": ["obat yang disebut dokter di transkrip, apa adanya"], "data_belum_ada": ["data penting yang tidak disebut, mis. tanda vital"]}',
    ].join('\n');
    const out = await executeResilientGemini({ prompt, systemInstruction: SCRIBE_SYSTEM }).catch(() => null);
    const draft = sanitizeDraft(parseSafeJson(out?.text));
    if (!out || !draft) {
      return res.status(503).json({ success: false, available: false, message: 'AI Scribe sedang tidak tersedia. Silakan isi SOAP secara manual.' });
    }
    const rec: ScribeDraft = {
      id: `sd-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      no_rm: text(req.body?.no_rm, 40),
      visit_id: text(req.body?.visit_id, 60),
      status: 'draf',
      model: out.modelUsed,
      draft,
      final: null,
      edited: false,
      created_by: who(req),
      created_at: new Date().toISOString(),
      decided_by: null,
      decided_at: null,
    };
    drafts.unshift(rec);
    return res.json({ success: true, draft_id: rec.id, model: rec.model, draft });
  });

  app.post('/api/v1/scribe/:id/decision', (req, res) => {
    const d = drafts.find((x) => x.id === req.params.id);
    if (!d) return res.status(404).json({ success: false, message: 'Draf tidak ditemukan.' });
    if (d.status !== 'draf') return res.status(409).json({ success: false, message: 'Draf sudah diputuskan.' });
    const approve = req.body?.action === 'approve';
    d.status = approve ? 'disetujui' : 'ditolak';
    d.decided_by = who(req);
    d.decided_at = new Date().toISOString();
    if (approve) {
      const f = req.body?.final && typeof req.body.final === 'object' ? sanitizeDraft({ ...d.draft, ...req.body.final, soap: undefined }) : null;
      d.final = f || d.draft;
      d.edited = JSON.stringify({ ...d.final, obat_disebut: [], data_belum_ada: [] }) !== JSON.stringify({ ...d.draft, obat_disebut: [], data_belum_ada: [] });
    }
    opts.audit?.({
      user: d.decided_by,
      role: role(req),
      action: approve ? 'AI_SCRIBE_APPROVED' : 'AI_SCRIBE_REJECTED',
      module: 'Clinical Scribe',
      ip: ip(req),
      status: 'SUCCESS',
      details: `Draf ${d.id} (${d.model}) untuk ${d.no_rm || '-'} ${approve ? (d.edited ? 'disetujui dengan koreksi' : 'disetujui tanpa koreksi') : 'ditolak'}.`,
    });
    return res.json({ success: true, status: d.status, edited: d.edited });
  });

  app.post('/api/v1/safety/check', (req, res) => {
    const obat = Array.isArray(req.body?.obat) ? req.body.obat.slice(0, 40) : [];
    const alerts = checkPrescription({
      obat: obat.map((o: any) => ({ name: text(o?.name, 160), qty: text(o?.qty, 40), rules: text(o?.rules, 160) })),
      alergi: req.body?.alergi,
      berat_kg: Number(req.body?.berat_kg) || null,
      usia_tahun: req.body?.usia_tahun != null && req.body.usia_tahun !== '' ? Number(req.body.usia_tahun) : null,
    });
    return res.json({
      success: true,
      source: 'aturan_tetap',
      alerts: alerts.map((a) => ({ ...a, wajib_konfirmasi: requiresAcknowledgement(a) })),
      checked_at: new Date().toISOString(),
    });
  });

  app.post('/api/v1/safety/acknowledge', (req, res) => {
    const reason = text(req.body?.reason, 500);
    const alerts: SafetyAlert[] = Array.isArray(req.body?.alerts) ? req.body.alerts.slice(0, 20) : [];
    if (reason.length < 5) return res.status(400).json({ success: false, message: 'Tuliskan alasan klinis (minimal 5 karakter).' });
    if (alerts.length === 0) return res.status(400).json({ success: false, message: 'Tidak ada peringatan yang dikonfirmasi.' });
    const ack: SafetyAck = {
      id: `ack-${Date.now().toString(36)}`,
      no_rm: text(req.body?.no_rm, 40),
      visit_id: text(req.body?.visit_id, 60),
      alerts: alerts.map((a) => ({ id: text(a.id, 200), level: text(a.level, 20), pesan: text(a.pesan, 300) })),
      reason,
      by: who(req),
      at: new Date().toISOString(),
    };
    acks.unshift(ack);
    opts.audit?.({
      user: ack.by,
      role: role(req),
      action: 'SAFETY_ALERT_OVERRIDE',
      module: 'Clinical Safety',
      ip: ip(req),
      status: 'WARNING',
      details: `${ack.alerts.length} peringatan resep untuk ${ack.no_rm || '-'} dikonfirmasi: "${reason}". ${ack.alerts.map((a) => `[${a.level}] ${a.pesan}`).join(' | ')}`.slice(0, 1000),
    });
    return res.json({ success: true, ack_id: ack.id });
  });
}

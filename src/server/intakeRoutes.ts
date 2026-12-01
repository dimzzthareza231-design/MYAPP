/**
 * Pre-visit check-in (agen Intake) + kotak checkpoint staf.
 *
 * Pasien:  POST /api/patient/intake/start          → pertanyaan lanjutan (AI bila disetujui pasien)
 *          POST /api/patient/intake/:id/answers    → draf pre-visit brief  (Checkpoint Pasien 1)
 *          POST /api/patient/intake/:id/confirm    → pasien kirim / koreksi → checkpoint ke klinik
 *          POST /api/patient/intake/:id/skip       → isi manual di klinik
 *          GET  /api/patient/intake?appointment_id=
 * Staf:    GET  /api/v1/checkpoints?status=open    → kotak tugas sesuai peran
 *          POST /api/v1/checkpoints/:id/resolve    → tinjau / tolak, dengan catatan
 */
import type express from 'express';
import type { PatientAccountContext } from './patientAccountRoutes';
import { persistArray, persistMap } from './persistence';
import { mirrorTable } from './patientRegistry';
import {
  detectRedFlags,
  generateFollowUpQuestions,
  generateBrief,
  applyBriefEdits,
  RED_FLAG_MESSAGE,
  type PreVisitBrief,
  type AgentMeta,
  type RedFlag,
} from './intakeAgent';

export interface PreVisitIntake {
  id: string;
  appointment_id: string;
  no_rm: string;
  pasien_nama: string;
  poli: string;
  tanggal: string;
  status: 'tanya' | 'draf' | 'dikirim' | 'dilewati';
  consent_ai: boolean;
  keluhan: string;
  qa: Array<{ q: string; a: string }>;
  obat: string;
  catatan: string;
  brief: PreVisitBrief | null;
  red_flags: RedFlag[];
  ai: { questions: AgentMeta | null; brief: AgentMeta | null };
  edited_by_patient: boolean;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
}

export interface Checkpoint {
  id: string;
  type: 'pre_visit_brief' | 'post_visit_report';
  status: 'open' | 'ditinjau' | 'ditolak';
  urgency: 'normal' | 'darurat';
  roles: string[];
  title: string;
  no_rm: string;
  pasien_nama: string;
  appointment_id: string;
  ref_id: string;
  summary: string;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_note: string | null;
  resolution_action?: string | null;
}

export interface CheckpointTypeHandler {
  /** Data tambahan untuk ditampilkan di Kotak Checkpoint. */
  detail: (c: Checkpoint) => Record<string, unknown>;
  /** Dipanggil setelah staf menyelesaikan checkpoint (mis. kabari pasien). */
  onResolve?: (c: Checkpoint) => Promise<void> | void;
}

const RESOLVE_ACTIONS = ['approve', 'reject', 'kontrol', 'edukasi', 'selesai'];

const CLINICAL_ROLES = ['dokter', 'perawat', 'pendaftaran', 'rekam_medis'];
const ADMIN_ROLES = ['super_admin', 'admin'];
const text = (v: unknown, max = 500) => String(v ?? '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const todayJakarta = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

export function registerIntakeRoutes(app: express.Express, ctx: PatientAccountContext) {
  const { appointmentsStore, normalizeRm } = ctx;
  const intakes = persistMap('publik.preVisitIntakes', 'publik', new Map<string, PreVisitIntake>());
  const checkpoints = persistArray<Checkpoint>('inti.checkpoints', 'inti', [], 2000);
  const typeHandlers = new Map<string, CheckpointTypeHandler>();

  mirrorTable('pre_visit_brief', 'id', () =>
    Array.from(intakes.values()).map((i) => ({
      id: i.id,
      appointment_id: i.appointment_id,
      no_rm: i.no_rm,
      status: i.status,
      consent_ai: i.consent_ai ? 1 : 0,
      keluhan: i.keluhan,
      brief: i.brief ? JSON.stringify(i.brief) : null,
      red_flags: JSON.stringify(i.red_flags),
      ai_model: i.ai.brief?.model || i.ai.questions?.model || null,
      ai_generated: i.ai.brief?.generated ? 1 : 0,
      edited_by_patient: i.edited_by_patient ? 1 : 0,
      reviewed_by: i.reviewed_by,
      reviewed_at: i.reviewed_at,
      created_at: i.created_at,
      sent_at: i.sent_at,
    })),
  );
  mirrorTable('checkpoint', 'id', () =>
    checkpoints.map((c) => ({
      id: c.id,
      type: c.type,
      status: c.status,
      urgency: c.urgency,
      roles: c.roles.join(','),
      no_rm: c.no_rm,
      appointment_id: c.appointment_id,
      ref_id: c.ref_id,
      summary: c.summary,
      created_at: c.created_at,
      resolved_at: c.resolved_at,
      resolved_by: c.resolved_by,
      resolution_note: c.resolution_note,
    })),
  );

  const publicView = (i: PreVisitIntake) => ({
    id: i.id,
    appointment_id: i.appointment_id,
    status: i.status,
    consent_ai: i.consent_ai,
    keluhan: i.keluhan,
    questions: i.qa.map((x) => x.q),
    brief: i.brief,
    red_flags: i.red_flags,
    red_flag_message: i.red_flags.length ? RED_FLAG_MESSAGE : null,
    ai_generated: !!(i.ai.brief?.generated || (i.status === 'tanya' && i.ai.questions?.generated)),
    sent_at: i.sent_at,
    reviewed: !!i.reviewed_at,
  });

  function session(req: express.Request, res: express.Response) {
    const s = ctx.resolveSession(req);
    if (!s) res.status(401).json({ success: false, message: 'Sesi pasien tidak valid. Silakan masuk ulang.' });
    return s;
  }

  function ownIntake(req: express.Request, res: express.Response) {
    const s = session(req, res);
    if (!s) return null;
    const i = intakes.get(req.params.id);
    if (!i || normalizeRm(i.no_rm) !== normalizeRm(s.no_rm)) {
      res.status(404).json({ success: false, message: 'Pre-visit check-in tidak ditemukan.' });
      return null;
    }
    return i;
  }

  // --- Pasien ---------------------------------------------------------------------------

  app.get('/api/patient/intake', (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const found = Array.from(intakes.values()).find(
      (i) => i.appointment_id === req.query.appointment_id && normalizeRm(i.no_rm) === normalizeRm(s.no_rm),
    );
    return res.json({ success: true, intake: found ? publicView(found) : null });
  });

  app.post('/api/patient/intake/start', async (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const apt = appointmentsStore.find((a) => a.id === req.body?.appointment_id);
    if (!apt || normalizeRm(apt.no_rm) !== normalizeRm(s.no_rm)) {
      return res.status(404).json({ success: false, message: 'Janji temu tidak ditemukan.' });
    }
    if (apt.status !== 'Menunggu' || apt.tanggal < todayJakarta()) {
      return res.status(409).json({ success: false, message: 'Pre-visit check-in hanya untuk janji temu yang akan datang.' });
    }
    const keluhan = text(req.body?.keluhan, 800);
    if (keluhan.length < 3) return res.status(400).json({ success: false, message: 'Tuliskan keluhan Anda terlebih dahulu.' });
    const consent = req.body?.consent_ai === true;
    const { questions, meta } = await generateFollowUpQuestions(keluhan, { poli: apt.poli }, consent);
    const existing = Array.from(intakes.values()).find((i) => i.appointment_id === apt.id && i.status !== 'dilewati');
    if (existing?.status === 'dikirim') {
      return res.status(409).json({ success: false, message: 'Pre-visit check-in untuk janji temu ini sudah dikirim.' });
    }
    const intake: PreVisitIntake = {
      id: existing?.id || `pv-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      appointment_id: apt.id,
      no_rm: normalizeRm(s.no_rm),
      pasien_nama: apt.pasien_nama,
      poli: apt.poli,
      tanggal: apt.tanggal,
      status: 'tanya',
      consent_ai: consent,
      keluhan,
      qa: questions.map((q) => ({ q, a: '' })),
      obat: '',
      catatan: '',
      brief: null,
      red_flags: detectRedFlags(keluhan),
      ai: { questions: meta, brief: null },
      edited_by_patient: false,
      reviewed_by: null,
      reviewed_at: null,
      created_at: existing?.created_at || nowIso(),
      updated_at: nowIso(),
      sent_at: null,
    };
    intakes.set(intake.id, intake);
    return res.json({ success: true, intake: publicView(intake) });
  });

  app.post('/api/patient/intake/:id/answers', async (req, res) => {
    const i = ownIntake(req, res);
    if (!i) return;
    if (i.status === 'dikirim') return res.status(409).json({ success: false, message: 'Sudah dikirim ke klinik.' });
    const answers: unknown[] = Array.isArray(req.body?.answers) ? req.body.answers : [];
    i.qa = i.qa.map((x, idx) => ({ q: x.q, a: text(answers[idx], 400) }));
    i.obat = text(req.body?.obat, 300);
    i.catatan = text(req.body?.catatan, 400);
    i.red_flags = detectRedFlags(i.keluhan, i.catatan, ...i.qa.map((x) => x.a));
    const { brief, meta } = await generateBrief(i.keluhan, i.qa, i.obat, i.catatan, i.consent_ai);
    i.brief = brief;
    i.ai.brief = meta;
    i.status = 'draf';
    i.updated_at = nowIso();
    return res.json({ success: true, intake: publicView(i) });
  });

  app.post('/api/patient/intake/:id/confirm', (req, res) => {
    const i = ownIntake(req, res);
    if (!i) return;
    if (i.status !== 'draf' || !i.brief) return res.status(409).json({ success: false, message: 'Belum ada ringkasan untuk dikirim.' });
    if (req.body?.edits) {
      const before = JSON.stringify(i.brief);
      i.brief = applyBriefEdits(i.brief, req.body.edits);
      i.edited_by_patient = i.edited_by_patient || JSON.stringify(i.brief) !== before;
      i.red_flags = detectRedFlags(i.keluhan, i.catatan, ...i.qa.map((x) => x.a), JSON.stringify(i.brief));
    }
    i.status = 'dikirim';
    i.sent_at = nowIso();
    i.updated_at = i.sent_at;
    const urgent = i.red_flags.length > 0;
    checkpoints.unshift({
      id: `cp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      type: 'pre_visit_brief',
      status: 'open',
      urgency: urgent ? 'darurat' : 'normal',
      roles: urgent ? ['dokter', 'perawat'] : CLINICAL_ROLES,
      title: `${urgent ? '⚠ TANDA BAHAYA · ' : ''}Pre-visit brief ${i.pasien_nama} (${i.poli}, ${i.tanggal})`,
      no_rm: i.no_rm,
      pasien_nama: i.pasien_nama,
      appointment_id: i.appointment_id,
      ref_id: i.id,
      summary: i.brief.keluhan_utama,
      created_at: i.sent_at,
      resolved_at: null,
      resolved_by: null,
      resolution_note: null,
    });
    ctx.audit?.('PRE_VISIT_BRIEF_SENT', i.no_rm, true, `Pre-visit brief ${i.id} dikirim pasien${i.edited_by_patient ? ' (dikoreksi)' : ''}${urgent ? ' · tanda bahaya' : ''}.`, req);
    return res.json({ success: true, message: 'Ringkasan terkirim ke klinik.', intake: publicView(i) });
  });

  app.post('/api/patient/intake/:id/skip', (req, res) => {
    const i = ownIntake(req, res);
    if (!i) return;
    if (i.status === 'dikirim') return res.status(409).json({ success: false, message: 'Sudah dikirim ke klinik.' });
    i.status = 'dilewati';
    i.updated_at = nowIso();
    return res.json({ success: true, message: 'Dilewati. Keluhan akan dicatat petugas di klinik.', intake: publicView(i) });
  });

  // --- Staf -----------------------------------------------------------------------------

  const canSee = (c: Checkpoint, role: string) => ADMIN_ROLES.includes(role) || c.roles.includes(role);

  app.get('/api/v1/checkpoints', (req, res) => {
    const role = req.staff?.roleId || 'super_admin'; // tanpa gerbang auth (dev/test): tampilkan semua
    const status = String(req.query.status || 'open');
    const list = checkpoints
      .filter((c) => canSee(c, role) && (status === 'all' || c.status === status))
      .sort((a, b) => (a.urgency === b.urgency ? b.created_at.localeCompare(a.created_at) : a.urgency === 'darurat' ? -1 : 1))
      .slice(0, 200)
      .map((c) => {
        const h = typeHandlers.get(c.type);
        if (h) return { ...c, ...h.detail(c) };
        const i = intakes.get(c.ref_id);
        return { ...c, brief: i?.brief || null, red_flags: i?.red_flags || [], ai_generated: !!i?.ai.brief?.generated, ai_model: i?.ai.brief?.model || null, edited_by_patient: !!i?.edited_by_patient, qa: i?.qa || [] };
      });
    return res.json({ success: true, total_open: checkpoints.filter((c) => c.status === 'open' && canSee(c, role)).length, checkpoints: list });
  });

  app.post('/api/v1/checkpoints/:id/resolve', async (req, res) => {
    const c = checkpoints.find((x) => x.id === req.params.id);
    const role = req.staff?.roleId || 'super_admin';
    if (!c || !canSee(c, role)) return res.status(404).json({ success: false, message: 'Checkpoint tidak ditemukan.' });
    if (c.status !== 'open') return res.status(409).json({ success: false, message: 'Checkpoint sudah diselesaikan.' });
    const requested = String(req.body?.action || 'approve');
    if (!RESOLVE_ACTIONS.includes(requested)) return res.status(400).json({ success: false, message: 'Aksi tidak dikenal.' });
    if ((requested === 'kontrol' || requested === 'edukasi') && text(req.body?.note, 500).length < 3) {
      return res.status(400).json({ success: false, message: 'Tuliskan catatan untuk pasien.' });
    }
    const action = requested === 'reject' ? 'ditolak' : 'ditinjau';
    const who = req.staff ? `${req.staff.nama} (${req.staff.username})` : 'Petugas';
    c.status = action;
    c.resolution_action = requested;
    c.resolved_at = nowIso();
    c.resolved_by = who;
    c.resolution_note = text(req.body?.note, 500) || null;
    await typeHandlers.get(c.type)?.onResolve?.(c);
    const i = intakes.get(c.ref_id);
    if (i && action === 'ditinjau') {
      i.reviewed_by = who;
      i.reviewed_at = c.resolved_at;
    }
    return res.json({ success: true, checkpoint: c });
  });

  /** Brief yang sudah dikirim pasien untuk satu janji temu (dipakai saat check-in QR). */
  function briefForAppointment(appointment_id: string) {
    const i = Array.from(intakes.values()).find((x) => x.appointment_id === appointment_id && x.status === 'dikirim');
    return i ? { id: i.id, brief: i.brief, red_flags: i.red_flags, ai_generated: !!i.ai.brief?.generated, edited_by_patient: i.edited_by_patient, sent_at: i.sent_at, reviewed_by: i.reviewed_by } : null;
  }

  function addCheckpoint(cp: Omit<Checkpoint, 'id' | 'status' | 'created_at' | 'resolved_at' | 'resolved_by' | 'resolution_note'>): Checkpoint {
    const full: Checkpoint = {
      ...cp,
      id: `cp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      status: 'open',
      created_at: nowIso(),
      resolved_at: null,
      resolved_by: null,
      resolution_note: null,
    };
    checkpoints.unshift(full);
    return full;
  }

  const registerCheckpointType = (type: Checkpoint['type'], h: CheckpointTypeHandler) => typeHandlers.set(type, h);
  const findCheckpoint = (id: string) => checkpoints.find((c) => c.id === id);

  const listCheckpoints = () => checkpoints;

  return { briefForAppointment, addCheckpoint, registerCheckpointType, findCheckpoint, listCheckpoints };
}

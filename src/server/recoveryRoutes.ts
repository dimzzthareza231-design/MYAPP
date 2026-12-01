/**
 * Pemulihan pasca-kunjungan + pengingat obat (aplikasi pasien) dan eskalasi ke tim klinik.
 *
 * Pasien:  GET  /api/patient/recovery                     → kunjungan yang bisa dilaporkan + riwayat laporan & balasan klinik
 *          POST /api/patient/recovery/guide               → panduan pulang bahasa awam (AI bila disetujui)
 *          POST /api/patient/recovery/report              → draf laporan kondisi        (Checkpoint Pasien 2)
 *          POST /api/patient/recovery/report/:id/confirm  → kirim; bila perlu perhatian → Checkpoint Inti 4 (eskalasi)
 *          GET/POST/DELETE /api/patient/reminders, POST /api/patient/reminders/:id/taken
 * Terjadwal: runDueReminders() dipanggil cron Worker tiap 10 menit → WhatsApp pengingat minum obat.
 */
import type express from 'express';
import type { PatientAccountContext } from './patientAccountRoutes';
import type { Checkpoint, CheckpointTypeHandler } from './intakeRoutes';
import type { ServerPatientRecord } from './patientPortalService';
import { persistMap } from './persistence';
import { mirrorTable } from './patientRegistry';
import { sendWhatsApp, normalizeWhatsAppNumber } from './whatsapp';
import { generateGuide, assessReport, summarizeReport, type CareGuide, type ReportAssessment } from './recoveryAgent';

export interface RecoveryReport {
  id: string;
  appointment_id: string;
  no_rm: string;
  pasien_nama: string;
  poli: string;
  tanggal_kunjungan: string;
  status: 'draf' | 'dikirim';
  kondisi: 'membaik' | 'sama' | 'memburuk';
  skala: number;
  efek_samping: string[];
  catatan: string;
  consent_ai: boolean;
  ringkasan: string;
  ai_generated: boolean;
  ai_model: string | null;
  assessment: ReportAssessment;
  checkpoint_id: string | null;
  balasan: { aksi: string; catatan: string | null; oleh: string | null; pada: string | null } | null;
  created_at: string;
  sent_at: string | null;
}

export interface MedReminder {
  id: string;
  no_rm: string;
  obat: string;
  dosis: string;
  jam: string[]; // HH:MM WIB
  mulai: string;
  sampai: string;
  aktif: boolean;
  sent: Record<string, string[]>;
  taken: Record<string, string[]>;
  created_at: string;
}

interface CheckpointApi {
  addCheckpoint: (cp: Omit<Checkpoint, 'id' | 'status' | 'created_at' | 'resolved_at' | 'resolved_by' | 'resolution_note'>) => Checkpoint;
  registerCheckpointType: (type: Checkpoint['type'], h: CheckpointTypeHandler) => void;
}

const text = (v: unknown, max = 500) => String(v ?? '').trim().slice(0, max);
const JAM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const jakarta = (ms = Date.now()) => new Date(ms + 7 * 3600_000);
const todayJakarta = (ms = Date.now()) => jakarta(ms).toISOString().slice(0, 10);
const minutesJakarta = (ms = Date.now()) => jakarta(ms).getUTCHours() * 60 + jakarta(ms).getUTCMinutes();
const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

// Disimpan di level modul agar cron (tanpa request) bisa mengaksesnya.
const reminders = new Map<string, MedReminder>();
let patientLookup: (no_rm: string) => ServerPatientRecord | undefined = () => undefined;
let persisted = false;

/** Kirim pengingat yang jatuh tempo (slot jam ≤ sekarang < slot + 20 menit), sekali per slot per hari. */
export async function runDueReminders(nowMs = Date.now()): Promise<{ sent: number; skipped: number }> {
  const today = todayJakarta(nowMs);
  const nowMin = minutesJakarta(nowMs);
  let sent = 0;
  let skipped = 0;
  for (const r of reminders.values()) {
    if (!r.aktif || today < r.mulai || today > r.sampai) continue;
    for (const jam of r.jam) {
      const slot = toMinutes(jam);
      if (nowMin < slot || nowMin - slot >= 20) continue;
      const done = r.sent[today] || [];
      if (done.includes(jam) || (r.taken[today] || []).includes(jam)) continue;
      const p = patientLookup(r.no_rm);
      r.sent = { [today]: [...done, jam] }; // simpan hanya hari ini agar data tidak membengkak
      if (!p || !normalizeWhatsAppNumber(p.no_hp)) {
        skipped++;
        continue;
      }
      const res = await sendWhatsApp({
        to: p.no_hp,
        message: `*MYITARU · Pengingat Obat* ⏰\n\nHalo ${p.nama}, waktunya minum *${r.obat}*${r.dosis ? ` (${r.dosis})` : ''} pukul ${jam} WIB.\nTandai "sudah diminum" di aplikasi pasien.\n\nPesan otomatis, mohon tidak dibalas.`,
      });
      res.sent ? sent++ : skipped++;
    }
  }
  return { sent, skipped };
}

export function registerRecoveryRoutes(app: express.Express, ctx: PatientAccountContext, cp: CheckpointApi) {
  const { appointmentsStore, patientsStore, normalizeRm } = ctx;
  const reports = persistMap('publik.recoveryReports', 'publik', new Map<string, RecoveryReport>());
  if (!persisted) {
    persistMap('publik.medReminders', 'publik', reminders);
    persisted = true;
  }
  patientLookup = (rm) => patientsStore.find((p) => normalizeRm(p.no_rm) === normalizeRm(rm));

  mirrorTable('laporan_pemulihan', 'id', () =>
    Array.from(reports.values()).map((r) => ({
      id: r.id,
      appointment_id: r.appointment_id,
      no_rm: r.no_rm,
      status: r.status,
      kondisi: r.kondisi,
      skala: r.skala,
      efek_samping: JSON.stringify(r.efek_samping),
      catatan: r.catatan,
      ringkasan: r.ringkasan,
      ai_generated: r.ai_generated ? 1 : 0,
      perlu_perhatian: r.assessment.perlu_perhatian ? 1 : 0,
      urgensi: r.assessment.urgensi,
      checkpoint_id: r.checkpoint_id,
      balasan: r.balasan ? JSON.stringify(r.balasan) : null,
      created_at: r.created_at,
      sent_at: r.sent_at,
    })),
  );

  // Checkpoint Inti 4: eskalasi laporan pasien ke dokter/perawat
  cp.registerCheckpointType('post_visit_report', {
    detail: (c) => {
      const r = reports.get(c.ref_id);
      return {
        report: r
          ? { kondisi: r.kondisi, skala: r.skala, efek_samping: r.efek_samping, catatan: r.catatan, ringkasan: r.ringkasan, alasan: r.assessment.alasan, tanggal_kunjungan: r.tanggal_kunjungan, poli: r.poli }
          : null,
        red_flags: r?.assessment.red_flags || [],
        ai_generated: !!r?.ai_generated,
        ai_model: r?.ai_model || null,
      };
    },
    onResolve: async (c) => {
      const r = reports.get(c.ref_id);
      if (!r) return;
      r.balasan = { aksi: c.resolution_action || 'selesai', catatan: c.resolution_note, oleh: c.resolved_by, pada: c.resolved_at };
      const p = patientLookup(r.no_rm);
      if ((c.resolution_action === 'kontrol' || c.resolution_action === 'edukasi') && p && normalizeWhatsAppNumber(p.no_hp)) {
        await sendWhatsApp({
          to: p.no_hp,
          message: `*MYITARU · Balasan Tim Klinik*\n\nHalo ${p.nama}, laporan pemulihan Anda sudah ditinjau.\n${c.resolution_action === 'kontrol' ? '📅 Anda dijadwalkan kontrol / tindak lanjut.' : '📘 Catatan edukasi:'}\n${c.resolution_note || ''}\n\nBila keluhan memberat, segera ke IGD atau hubungi 119.`,
        });
      }
    },
  });

  function session(req: express.Request, res: express.Response) {
    const s = ctx.resolveSession(req);
    if (!s) res.status(401).json({ success: false, message: 'Sesi pasien tidak valid. Silakan masuk ulang.' });
    return s;
  }

  const eligible = (rm: string) => {
    const today = todayJakarta();
    return appointmentsStore.filter(
      (a) => normalizeRm(a.no_rm) === normalizeRm(rm) && a.status !== 'Dibatalkan' && (!!a.checked_in_at || a.status === 'Selesai' || a.tanggal < today),
    );
  };

  const reportView = (r: RecoveryReport) => ({
    id: r.id,
    appointment_id: r.appointment_id,
    status: r.status,
    kondisi: r.kondisi,
    skala: r.skala,
    efek_samping: r.efek_samping,
    catatan: r.catatan,
    ringkasan: r.ringkasan,
    ai_generated: r.ai_generated,
    perlu_perhatian: r.assessment.perlu_perhatian,
    pesan: r.assessment.pesan_pasien,
    red_flags: r.assessment.red_flags,
    balasan: r.balasan,
    created_at: r.created_at,
    sent_at: r.sent_at,
  });

  app.get('/api/patient/recovery', (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const visits = eligible(s.no_rm)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
      .slice(0, 10)
      .map((a) => ({ id: a.id, poli: a.poli, dokter: a.dokter, tanggal: a.tanggal, nomor_antrian: a.nomor_antrian }));
    const mine = Array.from(reports.values())
      .filter((r) => normalizeRm(r.no_rm) === normalizeRm(s.no_rm) && r.status === 'dikirim')
      .sort((a, b) => (b.sent_at || '').localeCompare(a.sent_at || ''))
      .slice(0, 20)
      .map(reportView);
    return res.json({ success: true, visits, reports: mine });
  });

  app.post('/api/patient/recovery/guide', async (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const apt = eligible(s.no_rm).find((a) => a.id === req.body?.appointment_id);
    if (!apt) return res.status(404).json({ success: false, message: 'Kunjungan tidak ditemukan.' });
    const d = ctx.buildDossier(s.no_rm, s.authMethod, s.email);
    const r = d?.clinicalResume;
    const guide: CareGuide = await generateGuide(
      {
        diagnosis: r?.diagnosis_primer?.nama,
        instruksi: (r as any)?.instruksi_edukasi,
        kontrol: (r as any)?.jadwal_kontrol,
        obat: (d?.medications || []).filter((m) => !/stop|henti|selesai/i.test(m.status || '')).map((m) => ({ name: m.name, dose: m.dose, frequency: m.frequency })),
      },
      req.body?.consent_ai === true,
    );
    return res.json({ success: true, guide, visit: { id: apt.id, poli: apt.poli, dokter: apt.dokter, tanggal: apt.tanggal } });
  });

  app.post('/api/patient/recovery/report', async (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const apt = eligible(s.no_rm).find((a) => a.id === req.body?.appointment_id);
    if (!apt) return res.status(404).json({ success: false, message: 'Kunjungan tidak ditemukan.' });
    const kondisi = ['membaik', 'sama', 'memburuk'].includes(req.body?.kondisi) ? req.body.kondisi : null;
    const skala = Number(req.body?.skala);
    if (!kondisi || !Number.isFinite(skala) || skala < 0 || skala > 10) {
      return res.status(400).json({ success: false, message: 'Pilih kondisi dan skala keluhan 0–10.' });
    }
    const input = {
      kondisi,
      skala: Math.round(skala),
      efek_samping: (Array.isArray(req.body?.efek_samping) ? req.body.efek_samping : []).map((x: unknown) => text(x, 60)).filter(Boolean).slice(0, 10),
      catatan: text(req.body?.catatan, 800),
    };
    const consent = req.body?.consent_ai === true;
    const sum = await summarizeReport(input, { poli: apt.poli }, consent);
    const report: RecoveryReport = {
      id: `rr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      appointment_id: apt.id,
      no_rm: normalizeRm(s.no_rm),
      pasien_nama: apt.pasien_nama,
      poli: apt.poli,
      tanggal_kunjungan: apt.tanggal,
      status: 'draf',
      ...input,
      consent_ai: consent,
      ringkasan: sum.ringkasan,
      ai_generated: sum.ai_generated,
      ai_model: sum.model,
      assessment: assessReport(input),
      checkpoint_id: null,
      balasan: null,
      created_at: new Date().toISOString(),
      sent_at: null,
    };
    reports.set(report.id, report);
    return res.json({ success: true, report: reportView(report) });
  });

  app.post('/api/patient/recovery/report/:id/confirm', (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const r = reports.get(req.params.id);
    if (!r || normalizeRm(r.no_rm) !== normalizeRm(s.no_rm)) return res.status(404).json({ success: false, message: 'Laporan tidak ditemukan.' });
    if (r.status !== 'draf') return res.status(409).json({ success: false, message: 'Laporan sudah dikirim.' });
    if (req.body?.ringkasan !== undefined) r.ringkasan = text(req.body.ringkasan, 500) || r.ringkasan;
    r.status = 'dikirim';
    r.sent_at = new Date().toISOString();
    if (r.assessment.perlu_perhatian) {
      const c = cp.addCheckpoint({
        type: 'post_visit_report',
        urgency: r.assessment.urgensi === 'darurat' ? 'darurat' : 'normal',
        roles: ['dokter', 'perawat'],
        title: `${r.assessment.urgensi === 'darurat' ? '⚠ TANDA BAHAYA · ' : ''}Laporan pemulihan ${r.pasien_nama} (${r.poli}, kunjungan ${r.tanggal_kunjungan})`,
        no_rm: r.no_rm,
        pasien_nama: r.pasien_nama,
        appointment_id: r.appointment_id,
        ref_id: r.id,
        summary: r.ringkasan,
      });
      r.checkpoint_id = c.id;
    }
    ctx.audit?.('RECOVERY_REPORT_SENT', r.no_rm, true, `Laporan pemulihan ${r.id} dikirim${r.assessment.perlu_perhatian ? ` · eskalasi (${r.assessment.alasan.join('; ')})` : ' · stabil'}.`, req);
    return res.json({ success: true, report: reportView(r) });
  });

  // --- Pengingat obat ----------------------------------------------------------------------

  const reminderView = (r: MedReminder) => {
    const today = todayJakarta();
    return { id: r.id, obat: r.obat, dosis: r.dosis, jam: r.jam, mulai: r.mulai, sampai: r.sampai, aktif: r.aktif, diminum_hari_ini: r.taken[today] || [] };
  };

  app.get('/api/patient/reminders', (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const d = ctx.buildDossier(s.no_rm, s.authMethod, s.email);
    const list = Array.from(reminders.values()).filter((r) => normalizeRm(r.no_rm) === normalizeRm(s.no_rm)).map(reminderView);
    const saran = (d?.medications || []).filter((m) => !/stop|henti|selesai/i.test(m.status || '')).map((m) => ({ obat: m.name, dosis: m.dose, aturan: m.frequency }));
    return res.json({ success: true, reminders: list, saran });
  });

  app.post('/api/patient/reminders', (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const obat = text(req.body?.obat, 120);
    const jam: string[] = Array.from(new Set<string>((Array.isArray(req.body?.jam) ? req.body.jam : []).map((j: unknown) => text(j, 5)))).filter((j) => JAM_RE.test(j)).sort();
    const today = todayJakarta();
    const sampai = text(req.body?.sampai, 10) || today;
    const maxDate = todayJakarta(Date.now() + 90 * 86400_000);
    if (!obat) return res.status(400).json({ success: false, message: 'Nama obat wajib diisi.' });
    if (jam.length === 0 || jam.length > 6) return res.status(400).json({ success: false, message: 'Pilih 1–6 jam minum (format HH:MM).' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sampai) || sampai < today || sampai > maxDate) {
      return res.status(400).json({ success: false, message: 'Tanggal selesai harus hari ini sampai 90 hari ke depan.' });
    }
    if (Array.from(reminders.values()).filter((r) => normalizeRm(r.no_rm) === normalizeRm(s.no_rm)).length >= 20) {
      return res.status(400).json({ success: false, message: 'Maksimal 20 pengingat per pasien.' });
    }
    const r: MedReminder = {
      id: `rem-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      no_rm: normalizeRm(s.no_rm),
      obat,
      dosis: text(req.body?.dosis, 80),
      jam,
      mulai: today,
      sampai,
      aktif: true,
      sent: {},
      taken: {},
      created_at: new Date().toISOString(),
    };
    reminders.set(r.id, r);
    return res.status(201).json({ success: true, reminder: reminderView(r) });
  });

  app.delete('/api/patient/reminders/:id', (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const r = reminders.get(req.params.id);
    if (!r || normalizeRm(r.no_rm) !== normalizeRm(s.no_rm)) return res.status(404).json({ success: false, message: 'Pengingat tidak ditemukan.' });
    reminders.delete(r.id);
    return res.json({ success: true });
  });

  app.post('/api/patient/reminders/:id/taken', (req, res) => {
    const s = session(req, res);
    if (!s) return;
    const r = reminders.get(req.params.id);
    if (!r || normalizeRm(r.no_rm) !== normalizeRm(s.no_rm)) return res.status(404).json({ success: false, message: 'Pengingat tidak ditemukan.' });
    const jam = text(req.body?.jam, 5);
    if (!r.jam.includes(jam)) return res.status(400).json({ success: false, message: 'Jam tidak ada di jadwal.' });
    const today = todayJakarta();
    const list = new Set(r.taken[today] || []);
    req.body?.undo ? list.delete(jam) : list.add(jam);
    r.taken = { [today]: Array.from(list).sort() };
    return res.json({ success: true, reminder: reminderView(r) });
  });
}

/** Untuk test. */
export function _resetRecoveryForTests() {
  reminders.clear();
  persisted = false;
  patientLookup = () => undefined;
}

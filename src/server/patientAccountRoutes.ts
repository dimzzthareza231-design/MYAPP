/**
 * Rute aplikasi pasien (web publik): akun & profil, riwayat & janji temu, tagihan & dokumen.
 * Semua data pasien ikut dicerminkan ke database D1 `myitaru-app-pasien` (lihat patientRegistry.ts).
 */
import type express from 'express';
import type {
  BillingSnapshot,
  PatientDossierPayload,
  ServerAppointmentRecord,
  ServerBedRecord,
  ServerPatientRecord,
} from './patientPortalService';
import { listBillingRows, mirrorTable } from './patientRegistry';
import { registerCheckinRoutes } from './checkinRoutes';
import { registerIntakeRoutes } from './intakeRoutes';
import { registerRecoveryRoutes } from './recoveryRoutes';
import { registerBranchRoutes } from './branchRoutes';
import { verifyTurnstile, clientIp } from './turnstile';
import { normalizeWhatsAppNumber, sendWhatsApp, type WhatsAppResult } from './whatsapp';
import { makeVerificationCode, buildVerifyUrl, type QrDocType } from '../utils/qr';

interface Session {
  token: string;
  no_rm: string;
  authMethod: 'rm_dob' | 'google';
  email?: string;
}

export interface PatientAccountContext {
  patientsStore: ServerPatientRecord[];
  appointmentsStore: ServerAppointmentRecord[];
  bedsStore: ServerBedRecord[];
  billingSnapshots: Map<string, BillingSnapshot>;
  resolveSession: (req: express.Request) => Session | undefined;
  issueSession: (no_rm: string, authMethod: 'rm_dob' | 'google', email?: string) => Session;
  buildDossier: (no_rm: string, authMethod: 'rm_dob' | 'google', email?: string) => PatientDossierPayload | null;
  normalizeRm: (v: string) => string;
  publicOrigin: (req: express.Request) => string;
  audit?: (action: string, no_rm: string, ok: boolean, details: string, req: express.Request) => void;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const json = (v: unknown) => (v === undefined || v === null ? null : JSON.stringify(v));
const todayJakarta = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

export function nextRm(store: ServerPatientRecord[], now = new Date()): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const prefix = `RM-${yy}${mm}${dd}-`;
  const used = new Set(store.map((p) => p.no_rm));
  let seq = store.length + 101;
  while (used.has(prefix + String(seq).padStart(4, '0'))) seq++;
  return prefix + String(seq).padStart(4, '0');
}

/** Bentuk profil yang dikirim ke aplikasi pasien (tanpa NIK lengkap). */
export function profileView(p: ServerPatientRecord) {
  return {
    no_rm: p.no_rm,
    nama: p.nama,
    nik_masked: p.nik ? p.nik.slice(0, 4) + '********' + p.nik.slice(-4) : '',
    tanggal_lahir: p.tanggal_lahir,
    jenis_kelamin: p.jenis_kelamin,
    no_hp: p.no_hp,
    email: p.email || '',
    alamat: p.alamat,
    golongan_darah: p.golongan_darah,
    penjamin: p.penjamin,
    no_bpjs: p.no_bpjs || '',
    alergi: p.alergi || [],
    kontak_darurat_nama: p.kontak_darurat_nama || '',
    kontak_darurat_hp: p.kontak_darurat_hp || '',
  };
}

export function registerPatientAccountRoutes(app: express.Express, ctx: PatientAccountContext) {
  const { patientsStore, appointmentsStore, billingSnapshots, normalizeRm } = ctx;

  // --- Cermin ke D1 pasien -------------------------------------------------------------
  mirrorTable('pasien', 'no_rm', () =>
    patientsStore.map((p) => ({
      no_rm: p.no_rm,
      nik: p.nik ?? null,
      nama: p.nama,
      tanggal_lahir: p.tanggal_lahir ?? null,
      jenis_kelamin: p.jenis_kelamin ?? null,
      no_hp: p.no_hp ?? null,
      email: p.email ?? null,
      alamat: p.alamat ?? null,
      golongan_darah: p.golongan_darah ?? null,
      penjamin: p.penjamin ?? null,
      no_bpjs: p.no_bpjs ?? null,
      status: p.status ?? null,
      alergi: json(p.alergi),
      riwayat_penyakit: json(p.riwayat_penyakit),
      kontak_darurat_nama: p.kontak_darurat_nama ?? null,
      kontak_darurat_hp: p.kontak_darurat_hp ?? null,
      created_at: p.created_at ?? null,
    })),
  );
  mirrorTable('janji_temu', 'id', () =>
    appointmentsStore.map((a) => ({
      id: a.id,
      no_rm: a.no_rm,
      pasien_nama: a.pasien_nama ?? null,
      poli: a.poli ?? null,
      dokter: a.dokter ?? null,
      tanggal: a.tanggal ?? null,
      jam_praktek: a.jam_praktek ?? null,
      nomor_antrian: a.nomor_antrian ?? null,
      status: a.status ?? null,
      tipe: a.tipe ?? null,
      keluhan: a.keluhan ?? null,
      sumber: a.sumber ?? null,
      checked_in_at: a.checked_in_at ?? null,
      checked_in_by: a.checked_in_by ?? null,
      cabang_id: a.cabang_id ?? null,
      created_at: a.created_at ?? null,
    })),
  );
  mirrorTable('tagihan', 'invoice_number', () =>
    Array.from(billingSnapshots.values()).map((b) => ({
      invoice_number: b.invoiceNumber,
      no_rm: b.no_rm,
      penjamin: b.penjamin,
      status: b.status,
      total_biaya: b.totalBiaya,
      ditanggung_penjamin: b.ditanggungPenjamin,
      sisa_tagihan: b.sisaTagihan,
      items: json(b.items),
      created_at: b.created_at,
    })),
  );

  const intake = registerIntakeRoutes(app, ctx);
  registerCheckinRoutes(app, ctx, intake.briefForAppointment);
  registerRecoveryRoutes(app, ctx, intake);
  registerBranchRoutes(app, ctx, { listCheckpoints: intake.listCheckpoints });

  // --- Helper ------------------------------------------------------------------------
  const findPatient = (no_rm: string) => patientsStore.find((p) => normalizeRm(p.no_rm) === normalizeRm(no_rm));

  function requireSession(req: express.Request, res: express.Response): Session | null {
    const session = ctx.resolveSession(req);
    if (!session) {
      res.status(401).json({ success: false, message: 'Sesi pasien tidak valid. Silakan masuk ulang.' });
      return null;
    }
    return session;
  }

  async function notify(no_rm: string, message: string, imageUrl?: string): Promise<WhatsAppResult> {
    const p = findPatient(no_rm);
    if (!p || !normalizeWhatsAppNumber(p.no_hp)) {
      return { sent: false, status: 'invalid_number', detail: 'Nomor WhatsApp pasien belum terdaftar.' };
    }
    return sendWhatsApp({ to: p.no_hp, message, imageUrl });
  }

  // --- Akun & profil ------------------------------------------------------------------

  // Daftar akun pasien baru tanpa harus langsung membuat janji temu.
  app.post('/api/patient/register', async (req, res) => {
    const b = req.body || {};
    const captcha = await verifyTurnstile(b.turnstileToken, clientIp(req.headers as any), 'patient_register');
    if (!captcha.success) {
      return res.status(403).json({ success: false, message: 'Verifikasi keamanan (Cloudflare Turnstile) gagal.' });
    }
    const nama = text(b.nama, 120);
    const tanggal_lahir = text(b.tanggal_lahir, 10);
    const nik = text(b.nik, 16).replace(/\D/g, '');
    const no_hp = normalizeWhatsAppNumber(b.no_hp);
    const email = text(b.email, 120).toLowerCase();
    if (!nama || !DATE_RE.test(tanggal_lahir)) {
      return res.status(400).json({ success: false, message: 'Nama lengkap dan tanggal lahir wajib diisi.' });
    }
    if (nik && nik.length !== 16) return res.status(400).json({ success: false, message: 'NIK harus 16 digit.' });
    if (!no_hp) return res.status(400).json({ success: false, message: 'Nomor WhatsApp tidak valid.' });
    if (email && !EMAIL_RE.test(email)) return res.status(400).json({ success: false, message: 'Format email tidak valid.' });
    if (nik && patientsStore.some((p) => p.nik === nik)) {
      return res.status(409).json({
        success: false,
        message: 'NIK sudah terdaftar. Silakan masuk memakai No. RM dan tanggal lahir.',
      });
    }

    const patient: ServerPatientRecord = {
      id: `p-${Date.now()}`,
      no_rm: nextRm(patientsStore),
      nik,
      nama,
      tanggal_lahir,
      jenis_kelamin: b.jenis_kelamin === 'P' ? 'P' : 'L',
      alamat: text(b.alamat, 300) || '-',
      no_hp,
      email: email || undefined,
      golongan_darah: text(b.golongan_darah, 3) || '-',
      penjamin: text(b.penjamin, 60) || 'Umum / Mandiri',
      status: 'Rawat Jalan',
      alergi: [],
      riwayat_penyakit: [],
      created_at: new Date().toISOString(),
    };
    patientsStore.unshift(patient);
    const session = ctx.issueSession(patient.no_rm, 'rm_dob');
    const whatsapp = await sendWhatsApp({
      to: no_hp,
      message: [
        '*MYITARU · Akun Pasien Baru*',
        '',
        `Halo ${nama}, akun pasien Anda sudah dibuat.`,
        `No. RM : *${patient.no_rm}*`,
        '',
        'Masuk ke aplikasi pasien memakai No. RM dan tanggal lahir Anda.',
        `${ctx.publicOrigin(req)}/mobile`,
        '',
        'Pesan otomatis, mohon tidak dibalas.',
      ].join('\n'),
    });
    ctx.audit?.('PATIENT_SELF_REGISTER', patient.no_rm, true, `Akun pasien baru ${patient.no_rm} dibuat dari aplikasi pasien.`, req);
    return res.status(201).json({
      success: true,
      message: 'Akun pasien berhasil dibuat.',
      token: session.token,
      profile: profileView(patient),
      dossier: ctx.buildDossier(patient.no_rm, 'rm_dob'),
      whatsapp,
    });
  });

  app.get('/api/patient/profile', (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    const p = findPatient(session.no_rm);
    if (!p) return res.status(404).json({ success: false, message: 'Profil pasien tidak ditemukan.' });
    return res.json({ success: true, profile: profileView(p) });
  });

  app.put('/api/patient/profile', (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    const p = findPatient(session.no_rm);
    if (!p) return res.status(404).json({ success: false, message: 'Profil pasien tidak ditemukan.' });
    const b = req.body || {};

    if (b.no_hp !== undefined) {
      const hp = normalizeWhatsAppNumber(b.no_hp);
      if (!hp) return res.status(400).json({ success: false, message: 'Nomor WhatsApp tidak valid.' });
      p.no_hp = hp;
    }
    if (b.email !== undefined) {
      const email = text(b.email, 120).toLowerCase();
      if (email && !EMAIL_RE.test(email)) return res.status(400).json({ success: false, message: 'Format email tidak valid.' });
      p.email = email || undefined;
    }
    if (b.alamat !== undefined) p.alamat = text(b.alamat, 300) || '-';
    if (b.alergi !== undefined) {
      const list = Array.isArray(b.alergi) ? b.alergi : String(b.alergi).split(',');
      p.alergi = list.map((a: unknown) => text(a, 60)).filter(Boolean).slice(0, 20);
    }
    if (b.kontak_darurat_nama !== undefined) p.kontak_darurat_nama = text(b.kontak_darurat_nama, 120) || undefined;
    if (b.kontak_darurat_hp !== undefined) {
      const raw = text(b.kontak_darurat_hp, 20);
      const hp = raw ? normalizeWhatsAppNumber(raw) : '';
      if (raw && !hp) return res.status(400).json({ success: false, message: 'Nomor kontak darurat tidak valid.' });
      p.kontak_darurat_hp = hp || undefined;
    }
    ctx.audit?.('PATIENT_PROFILE_UPDATE', p.no_rm, true, `Profil pasien ${p.no_rm} diperbarui dari aplikasi pasien.`, req);
    return res.json({ success: true, message: 'Profil berhasil disimpan.', profile: profileView(p) });
  });

  // --- Riwayat & janji temu -----------------------------------------------------------

  app.get('/api/patient/appointments', (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    const rm = normalizeRm(session.no_rm);
    const list = appointmentsStore
      .filter((a) => normalizeRm(a.no_rm) === rm)
      .sort((x, y) => (y.tanggal + y.created_at).localeCompare(x.tanggal + x.created_at))
      .map((a) => ({
        ...a,
        bisa_diubah: a.status === 'Menunggu' && a.tanggal >= todayJakarta(),
      }));
    return res.json({ success: true, appointments: list });
  });

  function ownAppointment(req: express.Request, res: express.Response) {
    const session = requireSession(req, res);
    if (!session) return null;
    const apt = appointmentsStore.find((a) => a.id === req.params.id);
    if (!apt || normalizeRm(apt.no_rm) !== normalizeRm(session.no_rm)) {
      res.status(404).json({ success: false, message: 'Janji temu tidak ditemukan.' });
      return null;
    }
    if (apt.status !== 'Menunggu' || apt.tanggal < todayJakarta()) {
      res.status(409).json({ success: false, message: `Janji temu berstatus "${apt.status}" tidak bisa diubah.` });
      return null;
    }
    return apt;
  }

  app.post('/api/patient/appointments/:id/cancel', async (req, res) => {
    const apt = ownAppointment(req, res);
    if (!apt) return;
    apt.status = 'Dibatalkan';
    const whatsapp = await notify(
      apt.no_rm,
      `*MYITARU · Janji Temu Dibatalkan*\n\nAntrean *${apt.nomor_antrian}* (${apt.poli}, ${apt.dokter}) tanggal ${apt.tanggal} telah dibatalkan atas permintaan Anda.\n\nPesan otomatis, mohon tidak dibalas.`,
    );
    ctx.audit?.('PATIENT_APPOINTMENT_CANCEL', apt.no_rm, true, `Janji temu ${apt.nomor_antrian} dibatalkan pasien.`, req);
    return res.json({ success: true, message: 'Janji temu dibatalkan.', appointment: apt, whatsapp });
  });

  app.post('/api/patient/appointments/:id/reschedule', async (req, res) => {
    const tanggal = text(req.body?.tanggal, 10);
    if (!DATE_RE.test(tanggal) || tanggal < todayJakarta()) {
      return res.status(400).json({ success: false, message: 'Pilih tanggal hari ini atau sesudahnya.' });
    }
    const apt = ownAppointment(req, res);
    if (!apt) return;
    const lama = apt.tanggal;
    apt.tanggal = tanggal;
    const whatsapp = await notify(
      apt.no_rm,
      `*MYITARU · Jadwal Diubah*\n\nAntrean *${apt.nomor_antrian}* (${apt.poli}, ${apt.dokter}) dipindah dari ${lama} ke *${tanggal}*, ${apt.jam_praktek}.\n\nPesan otomatis, mohon tidak dibalas.`,
    );
    ctx.audit?.('PATIENT_APPOINTMENT_RESCHEDULE', apt.no_rm, true, `Janji temu ${apt.nomor_antrian} dipindah ${lama} → ${tanggal}.`, req);
    return res.json({ success: true, message: 'Jadwal janji temu diubah.', appointment: apt, whatsapp });
  });

  // --- Tagihan & dokumen --------------------------------------------------------------

  app.get('/api/patient/billings', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    ctx.buildDossier(session.no_rm, session.authMethod, session.email); // catat tagihan hari ini
    const rm = normalizeRm(session.no_rm);
    const byInvoice = new Map<string, BillingSnapshot>();
    for (const row of await listBillingRows(rm).catch(() => [])) {
      byInvoice.set(String(row.invoice_number), {
        invoiceNumber: String(row.invoice_number),
        no_rm: rm,
        penjamin: String(row.penjamin ?? ''),
        status: String(row.status ?? '') as BillingSnapshot['status'],
        totalBiaya: Number(row.total_biaya ?? 0),
        ditanggungPenjamin: Number(row.ditanggung_penjamin ?? 0),
        sisaTagihan: Number(row.sisa_tagihan ?? 0),
        items: row.items ? JSON.parse(String(row.items)) : [],
        created_at: String(row.created_at ?? ''),
      });
    }
    for (const b of billingSnapshots.values()) if (normalizeRm(b.no_rm) === rm) byInvoice.set(b.invoiceNumber, b);
    const billings = Array.from(byInvoice.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
    return res.json({ success: true, billings });
  });

  // Kirim ringkasan dokumen (hasil lab/radiologi atau resume medis) + QR verifikasi ke WhatsApp.
  app.post('/api/patient/documents/whatsapp', async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    const dossier = ctx.buildDossier(session.no_rm, session.authMethod, session.email);
    if (!dossier) return res.status(404).json({ success: false, message: 'Data rekam medis tidak ditemukan.' });

    const kind = req.body?.type === 'resume' ? 'resume' : 'lab';
    let type: QrDocType;
    let docId: string;
    let lines: string[];
    if (kind === 'resume') {
      if (!dossier.clinicalResume) return res.status(404).json({ success: false, message: 'Resume medis belum tersedia.' });
      type = 'RES';
      docId = `${dossier.patient.no_rm}-RES`;
      const r = dossier.clinicalResume;
      docId = r.no_resume || docId;
      lines = [
        '*MYITARU · Resume Medis*',
        '',
        `Pasien    : ${dossier.patient.nama} (No. RM ${dossier.patient.no_rm})`,
        `No. Resume: ${r.no_resume}`,
        `Layanan   : ${r.layanan} · ${r.unit_pelayanan}`,
        `DPJP      : ${r.dokter_dpjp}`,
        `Tanggal   : ${r.tgl_masuk}${r.tgl_keluar ? ' s.d. ' + r.tgl_keluar : ''}`,
        r.diagnosis_primer ? `Diagnosis : ${r.diagnosis_primer.kode_icd10} ${r.diagnosis_primer.nama}` : '',
      ].filter(Boolean);
    } else {
      const lab = dossier.labRadResults.find((l) => l.id === req.body?.id);
      if (!lab) return res.status(404).json({ success: false, message: 'Hasil pemeriksaan tidak ditemukan.' });
      type = lab.jenis.toLowerCase().includes('rad') ? 'RAD' : 'LAB';
      docId = lab.id;
      lines = [
        `*MYITARU · Hasil ${type === 'RAD' ? 'Radiologi' : 'Laboratorium'}*`,
        '',
        `Pasien      : ${dossier.patient.nama} (No. RM ${dossier.patient.no_rm})`,
        `Pemeriksaan : ${lab.pemeriksaan}`,
        `Tanggal     : ${lab.tanggal}`,
        `Dokter      : ${lab.dokter}`,
        `Status      : ${lab.status}`,
        '',
        `Hasil: ${lab.hasil}`,
      ];
    }
    const origin = ctx.publicOrigin(req);
    const code = makeVerificationCode(type, docId);
    lines.push('', 'Keaslian dokumen bisa dicek di:', buildVerifyUrl(code, origin), '', 'Pesan otomatis, mohon tidak dibalas.');
    const whatsapp = await notify(session.no_rm, lines.join('\n'), `${origin}/api/public/qr/${code}.png`);
    ctx.audit?.('PATIENT_DOCUMENT_WHATSAPP', session.no_rm, whatsapp.sent, `Kirim dokumen ${type} ${docId} via WhatsApp: ${whatsapp.status}.`, req);
    return res.status(whatsapp.sent ? 200 : 502).json({
      success: whatsapp.sent,
      message: whatsapp.sent ? 'Dokumen terkirim ke WhatsApp Anda.' : whatsapp.detail,
      whatsapp,
    });
  });
}

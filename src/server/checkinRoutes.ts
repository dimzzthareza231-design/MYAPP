/**
 * Check-in pasien dengan QR bertanda tangan.
 * - Pasien (web publik):  GET  /api/patient/checkin-qr     → token QR untuk ditunjukkan di loket.
 * - Staf (aplikasi inti): POST /api/v1/checkin/verify     → validasi QR + data pasien + booking online.
 *                         POST /api/v1/checkin/confirm    → tandai pasien sudah check-in.
 *                         GET  /api/v1/checkin/today      → daftar booking online hari ini & status check-in.
 */
import type express from 'express';
import type { PatientAccountContext } from './patientAccountRoutes';
import type { ServerAppointmentRecord } from './patientPortalService';
import { createCheckinToken, verifyCheckinToken, checkinSecret } from './checkinToken';
import { sendWhatsApp, normalizeWhatsAppNumber } from './whatsapp';

export const todayJakarta = (nowMs = Date.now()) => new Date(nowMs + 7 * 3600_000).toISOString().slice(0, 10);

const maskPhone = (hp: string) => (hp && hp.length > 6 ? hp.slice(0, 4) + '****' + hp.slice(-3) : hp || '-');

function appointmentView(a: ServerAppointmentRecord) {
  return {
    id: a.id,
    no_rm: a.no_rm,
    pasien_nama: a.pasien_nama,
    poli: a.poli,
    dokter: a.dokter,
    tanggal: a.tanggal,
    jam_praktek: a.jam_praktek,
    nomor_antrian: a.nomor_antrian,
    status: a.status,
    sumber: a.sumber || 'loket',
    keluhan: a.keluhan || '',
    checked_in_at: a.checked_in_at || null,
    checked_in_by: a.checked_in_by || null,
    cabang_id: a.cabang_id || 'MYI-JKT',
  };
}

export function registerCheckinRoutes(
  app: express.Express,
  ctx: PatientAccountContext,
  briefFor: (appointment_id: string) => unknown = () => null,
) {
  const { appointmentsStore, normalizeRm } = ctx;

  app.get('/api/patient/checkin-qr', (req, res) => {
    const session = ctx.resolveSession(req);
    if (!session) return res.status(401).json({ success: false, message: 'Sesi pasien tidak valid. Silakan masuk ulang.' });
    const { token, expiresAt } = createCheckinToken(normalizeRm(session.no_rm));
    return res.json({ success: true, qr: token, expires_at: expiresAt });
  });

  function verify(req: express.Request, res: express.Response) {
    const result = verifyCheckinToken(req.body?.qr);
    if (!result.valid) {
      ctx.audit?.('CHECKIN_QR_REJECTED', '-', false, `QR check-in ditolak (${result.reason}).`, req);
      res.status(result.reason === 'expired' ? 410 : 400).json({ success: false, valid: false, reason: result.reason, message: result.message });
      return null;
    }
    const dossier = ctx.buildDossier(result.no_rm, 'rm_dob');
    if (!dossier) {
      res.status(404).json({ success: false, valid: false, reason: 'not_found', message: 'QR sah, tetapi data pasien tidak ditemukan.' });
      return null;
    }
    return { result, dossier };
  }

  app.post('/api/v1/checkin/verify', (req, res) => {
    const v = verify(req, res);
    if (!v) return;
    const { result, dossier } = v;
    const today = todayJakarta();
    const rm = normalizeRm(result.no_rm);
    const mine = appointmentsStore.filter((a) => normalizeRm(a.no_rm) === rm && a.status !== 'Dibatalkan');
    const p = dossier.patient;
    ctx.audit?.('CHECKIN_QR_VERIFIED', rm, true, `QR check-in pasien ${rm} tervalidasi.`, req);
    return res.json({
      success: true,
      valid: true,
      qr_expires_at: result.expiresAt,
      signed: checkinSecret().configured,
      patient: {
        no_rm: p.no_rm,
        nama: p.nama,
        nik_masked: p.nik_masked,
        tanggal_lahir: p.tanggal_lahir,
        jenis_kelamin: p.jenis_kelamin,
        golongan_darah: p.golongan_darah,
        penjamin: p.penjamin,
        no_bpjs: p.no_bpjs || '',
        no_hp: maskPhone(p.no_hp),
        alamat: p.alamat,
        alergi: dossier.allergies.map((a) => a.allergen),
      },
      today: mine.filter((a) => a.tanggal === today).map((a) => ({ ...appointmentView(a), pre_visit: briefFor(a.id) })),
      upcoming: mine
        .filter((a) => a.tanggal > today)
        .sort((x, y) => x.tanggal.localeCompare(y.tanggal))
        .slice(0, 5)
        .map(appointmentView),
    });
  });

  app.post('/api/v1/checkin/confirm', async (req, res) => {
    const v = verify(req, res);
    if (!v) return;
    const rm = normalizeRm(v.result.no_rm);
    const apt = appointmentsStore.find((a) => a.id === req.body?.appointment_id);
    if (!apt || normalizeRm(apt.no_rm) !== rm) {
      return res.status(404).json({ success: false, message: 'Janji temu tidak ditemukan untuk pasien ini.' });
    }
    if (apt.tanggal !== todayJakarta()) {
      return res.status(409).json({ success: false, message: `Janji temu ini untuk tanggal ${apt.tanggal}, bukan hari ini.` });
    }
    if (apt.status === 'Dibatalkan' || apt.status === 'Selesai') {
      return res.status(409).json({ success: false, message: `Janji temu berstatus "${apt.status}".` });
    }
    if (apt.checked_in_at) {
      return res.json({ success: true, already: true, message: 'Pasien sudah check-in sebelumnya.', appointment: appointmentView(apt) });
    }
    apt.checked_in_at = new Date().toISOString();
    apt.checked_in_by = String(req.body?.petugas || 'Petugas Pendaftaran').slice(0, 80);

    let whatsapp = { sent: false, status: 'invalid_number' as string };
    if (normalizeWhatsAppNumber(v.dossier.patient.no_hp)) {
      whatsapp = await sendWhatsApp({
        to: v.dossier.patient.no_hp,
        message: `*MYITARU · Check-in Berhasil*\n\nHalo ${apt.pasien_nama}, Anda sudah check-in.\nAntrean *${apt.nomor_antrian}* · ${apt.poli} (${apt.dokter}).\nSilakan menunggu panggilan di ruang tunggu poli.\n\nPesan otomatis, mohon tidak dibalas.`,
      });
    }
    ctx.audit?.('CHECKIN_CONFIRMED', rm, true, `Check-in ${apt.nomor_antrian} (${apt.poli}) via QR oleh ${apt.checked_in_by}.`, req);
    return res.json({ success: true, message: `Check-in ${apt.nomor_antrian} berhasil.`, appointment: appointmentView(apt), whatsapp });
  });

  app.get('/api/v1/checkin/today', (req, res) => {
    const today = todayJakarta();
    const list = appointmentsStore
      .filter((a) => a.tanggal === today && a.sumber === 'online' && a.status !== 'Dibatalkan')
      .sort((x, y) => x.nomor_antrian.localeCompare(y.nomor_antrian))
      .map(appointmentView);
    return res.json({
      success: true,
      tanggal: today,
      total: list.length,
      sudah_checkin: list.filter((a) => a.checked_in_at).length,
      appointments: list,
    });
  });
}

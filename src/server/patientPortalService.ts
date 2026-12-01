import crypto from 'crypto';
import type express from 'express';
import { qrPng } from './qrPng';
import { verifyTurnstile, clientIp } from './turnstile';
import { registerPatientAccountRoutes } from './patientAccountRoutes';
import { resolveBranchId } from './branchRoutes';
import { persistMap } from './persistence';
import { sendWhatsApp, bookingMessage, billingMessage, normalizeWhatsAppNumber, type WhatsAppResult } from './whatsapp';
import { makeVerificationCode, verifyVerificationCode, buildVerifyUrl } from '../utils/qr';
import { MASTER_POLIKLINIK, SEMUA_DOKTER } from '../data/seedData';
import {
  generateAllPatientsWithResumes,
  generate50LabAndRadRequests,
  type PatientFullRecord,
  type ClinicalResume
} from '../data/patientPelayananData';

export interface ServerPatientRecord {
  id: string;
  no_rm: string;
  nik: string;
  nama: string;
  tanggal_lahir: string;
  jenis_kelamin: 'L' | 'P';
  alamat: string;
  no_hp: string;
  golongan_darah: string;
  penjamin: string;
  no_bpjs?: string;
  status: 'Rawat Jalan' | 'Rawat Inap' | 'IGD' | 'Selesai';
  alergi?: string[];
  riwayat_penyakit?: string[];
  email?: string;
  kontak_darurat_nama?: string;
  kontak_darurat_hp?: string;
  created_at: string;
}

export type BillingSnapshot = PatientDossierPayload['billing'] & { no_rm: string; created_at: string };

export interface ServerAppointmentRecord {
  id: string;
  pasien_id: string;
  pasien_nama: string;
  no_rm: string;
  poli: string;
  dokter: string;
  tanggal: string;
  jam_praktek: string;
  nomor_antrian: string;
  status: 'Menunggu' | 'Panggil' | 'Diperiksa' | 'Selesai' | 'Dibatalkan';
  tipe: 'Rawat Jalan' | 'IGD' | 'Konsultasi';
  keluhan?: string;
  /** 'online' = booking dari web publik / aplikasi pasien */
  sumber?: 'online' | 'loket';
  checked_in_at?: string;
  checked_in_by?: string;
  /** Kode cabang (kosong = cabang utama). */
  cabang_id?: string;
  riwayat_cabang?: Array<{ dari: string; ke: string; alasan: string; oleh: string; pada: string }>;
  created_at: string;
}

export interface ServerBedRecord {
  id: string;
  bangsal: string;
  ruangan: string;
  nomor_bed: string;
  kelas: string;
  status: string;
  pasien_nama?: string;
  no_rm?: string;
  tanggal_masuk?: string;
  tarif_per_hari: number;
}

interface PatientSession {
  token: string;
  no_rm: string;
  authMethod: 'rm_dob' | 'google';
  email?: string;
  verifiedAt: string;
}

export interface PatientDossierPayload {
  patient: {
    id: string;
    no_rm: string;
    nama: string;
    nik_masked: string;
    tanggal_lahir: string;
    jenis_kelamin: 'L' | 'P';
    golongan_darah: string;
    penjamin: string;
    no_bpjs?: string;
    no_hp: string;
    alamat: string;
    status: string;
  };
  authMethod: 'rm_dob' | 'google';
  linkedEmail?: string;
  activeQueues: Array<{
    id: string;
    poli: string;
    dokter: string;
    tanggal: string;
    jam_praktek: string;
    nomor_antrian: string;
    status: string;
    tipe: string;
    estimasi_menit: number;
    poli_sedang_dipanggil: string;
  }>;
  allergies: Array<{ allergen: string; reaction: string; severity: string }>;
  vitalsLatest: {
    date: string;
    bp: string;
    hr: string;
    temp: string;
    rr: string;
    spo2: string;
    bb: string;
    tb: string;
  } | null;
  clinicalResume: ClinicalResume | null;
  problemList: Array<{ nama: string; kode_icd10: string; severity: string; status: string }>;
  medications: Array<{ name: string; dose: string; frequency: string; status: string }>;
  labRadResults: Array<{
    id: string;
    jenis: string;
    pemeriksaan: string;
    tanggal: string;
    dokter: string;
    status: string;
    hasil: string;
    loinc?: string;
  }>;
  billing: {
    invoiceNumber: string;
    penjamin: string;
    status: 'Ditanggung BPJS' | 'Lunas' | 'Menunggu Pembayaran' | 'Belum Ada Tagihan';
    totalBiaya: number;
    ditanggungPenjamin: number;
    sisaTagihan: number;
    items: Array<{ nama: string; kategori: string; nominal: number }>;
  };
  /** true = berisi data contoh untuk uji coba, bukan rekam medis asli. */
  demo: boolean;
  inpatientStay: {
    bangsal: string;
    ruangan: string;
    nomor_bed: string;
    kelas: string;
    tanggal_masuk?: string;
  } | null;
}

export interface ServerFcmTokenRecord {
  token: string;
  no_rm: string;
  mode: 'fcm_web_push' | 'realtime_sse_fallback';
  platform: 'web' | 'pwa' | 'android' | 'ios';
  queueAlertsEnabled: boolean;
  labAlertsEnabled: boolean;
  active: boolean;
  updatedAt: string;
}

export interface ServerPatientNotification {
  id: string;
  no_rm: string;
  type: 'queue_call' | 'lab_ready' | 'system';
  title: string;
  body: string;
  poli?: string;
  nomor_antrian?: string;
  lab_order_id?: string;
  channel: 'fcm_push' | 'fcm_foreground' | 'sse_realtime' | 'firestore_realtime';
  read: boolean;
  createdAt: string;
}

function normalizeRm(val: string): string {
  return String(val || '').trim().toUpperCase();
}

function normalizeDob(val: string): string {
  return String(val || '').trim().slice(0, 10);
}

function maskNik(nik: string): string {
  if (!nik || nik.length < 8) return '';
  return `${nik.slice(0, 6)}••••••${nik.slice(-4)}`;
}

function maskPatientName(name: string): string {
  const parts = String(name || 'Pasien').trim().split(/\s+/);
  return parts
    .map((part, idx) => {
      if (idx === 0 && /^(ny\.|tn\.|an\.|sdr\.|sdri\.)$/i.test(part)) {
        return part;
      }
      if (part.length <= 2) return `${part[0] || ''}*`;
      return `${part[0]}${'*'.repeat(Math.min(6, part.length - 1))}`;
    })
    .join(' ');
}

const DEFAULT_PUBLIC_ORIGIN = 'https://db-publik.myitaru.my.id';
const PUBLIC_HOSTS = new Set(['db-publik.myitaru.my.id', 'myitaru.my.id']);

/** Origin web publik untuk link/QR di pesan WhatsApp (host request bila itu domain publik). */
function publicOrigin(req: express.Request): string {
  const host = String(req.headers.host || '').toLowerCase();
  return PUBLIC_HOSTS.has(host) ? `https://${host}` : DEFAULT_PUBLIC_ORIGIN;
}

/** Akun pasien uji coba resmi (ditampilkan di layar login). Hanya akun ini + rekam demo bawaan yang memakai data contoh. */
const DEMO_RMS = new Set(['RM-260101-0001', 'RM-260102-0002']);

export function registerPatientPortalRoutes(
  app: express.Express,
  deps: {
    patientsStore: ServerPatientRecord[];
    appointmentsStore: ServerAppointmentRecord[];
    bedsStore: ServerBedRecord[];
    createAuditLog?: (entry: {
      user: string;
      role: string;
      action: string;
      module: string;
      ip: string;
      status: 'SUCCESS' | 'FAILED' | 'WARNING';
      details: string;
    }) => void;
  }
) {
  const { patientsStore, appointmentsStore, bedsStore, createAuditLog } = deps;

  // Lazy-seeded rich clinical records + lab/rad dataset
  const fullClinicalPatients: PatientFullRecord[] = generateAllPatientsWithResumes();
  const labRadDataset = generate50LabAndRadRequests();

  // Map email -> no_rm for Google-authenticated patients
  const googlePatientLinks = new Map<string, string>([
    ['dimzzthareza231@gmail.com', 'RM-260101-0001']
  ]);

  // Active verified patient session tokens
  const patientSessions = new Map<string, PatientSession>();

  const doctorServedBoost = new Map<string, number>();

  // Real-time FCM tokens, notification inbox, dynamic lab reports, and SSE streams per No. RM
  const fcmTokensByRm = new Map<string, ServerFcmTokenRecord[]>();
  const notificationsByRm = new Map<string, ServerPatientNotification[]>();
  const dynamicLabResultsByRm = new Map<string, PatientDossierPayload['labRadResults']>();
  const sseClientsByRm = new Map<string, Set<express.Response>>();
  // Snapshot tagihan harian per pasien (dicerminkan ke tabel `tagihan` di D1 pasien)
  const billingSnapshots = new Map<string, BillingSnapshot>();

  // Persistensi data portal pasien ke D1 (myitaru-web-publik)
  persistMap('publik.googlePatientLinks', 'publik', googlePatientLinks);
  persistMap('publik.patientSessions', 'publik', patientSessions);
  persistMap('publik.doctorServedBoost', 'publik', doctorServedBoost);
  persistMap('publik.fcmTokensByRm', 'publik', fcmTokensByRm);
  persistMap('publik.notificationsByRm', 'publik', notificationsByRm);
  persistMap('publik.dynamicLabResultsByRm', 'publik', dynamicLabResultsByRm);

  function resolveSessionFromReq(req: express.Request): PatientSession | undefined {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const queryToken = String(req.query.token || '').trim();
    const token = bearer || queryToken;
    return patientSessions.get(token);
  }

  async function dispatchPatientNotification(params: {
    no_rm: string;
    type: 'queue_call' | 'lab_ready' | 'system';
    title: string;
    body: string;
    poli?: string;
    nomor_antrian?: string;
    lab_order_id?: string;
    force?: boolean;
  }): Promise<{ deliveredSse: number; fcmTargets: number; notification: ServerPatientNotification }> {
    const targetRm = normalizeRm(params.no_rm);
    const registeredTokens = (fcmTokensByRm.get(targetRm) || []).filter((t) => t.active);

    const anyEnabledForType =
      registeredTokens.length === 0 ||
      registeredTokens.some((t) =>
        params.type === 'queue_call'
          ? t.queueAlertsEnabled
          : params.type === 'lab_ready'
          ? t.labAlertsEnabled
          : true
      );

    const hasWebPushToken = registeredTokens.some((t) => t.mode === 'fcm_web_push');

    const notification: ServerPatientNotification = {
      id: `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      no_rm: targetRm,
      type: params.type,
      title: params.title.slice(0, 160),
      body: params.body.slice(0, 500),
      poli: params.poli,
      nomor_antrian: params.nomor_antrian,
      lab_order_id: params.lab_order_id,
      channel: hasWebPushToken ? 'fcm_push' : 'sse_realtime',
      read: false,
      createdAt: new Date().toISOString()
    };

    if (!params.force && !anyEnabledForType) {
      return { deliveredSse: 0, fcmTargets: 0, notification };
    }

    const existingList = notificationsByRm.get(targetRm) || [];
    notificationsByRm.set(targetRm, [notification, ...existingList].slice(0, 40));

    // Optional relay to FCM HTTP legacy endpoint if FCM_SERVER_KEY is configured on server env
    const fcmServerKey = process.env.FCM_SERVER_KEY;
    const realFcmTokens = registeredTokens
      .filter((t) => t.mode === 'fcm_web_push' && !t.token.startsWith('fcm_sse_'))
      .map((t) => t.token);

    if (fcmServerKey && realFcmTokens.length > 0) {
      try {
        await fetch('https://fcm.googleapis.com/fcm/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `key=${fcmServerKey}`
          },
          body: JSON.stringify({
            registration_ids: realFcmTokens,
            notification: {
              title: notification.title,
              body: notification.body,
              icon: '/pwa-192x192.png'
            },
            data: {
              id: notification.id,
              type: notification.type,
              no_rm: notification.no_rm,
              poli: notification.poli || '',
              nomor_antrian: notification.nomor_antrian || '',
              lab_order_id: notification.lab_order_id || '',
              url: notification.type === 'lab_ready' ? '/mobile?tab=hasil' : '/mobile?tab=beranda'
            }
          })
        });
      } catch (err) {
        console.warn('[FCM Relay] External FCM HTTP relay skipped:', err);
      }
    }

    // Real-time SSE broadcast to all connected mobile tabs/PWAs of this patient
    const listeners = sseClientsByRm.get(targetRm);
    let deliveredSse = 0;
    if (listeners && listeners.size > 0) {
      const payload = `event: patient_notification\ndata: ${JSON.stringify(notification)}\n\n`;
      listeners.forEach((clientRes) => {
        try {
          clientRes.write(payload);
          deliveredSse += 1;
        } catch {
          listeners.delete(clientRes);
        }
      });
    }

    return {
      deliveredSse,
      fcmTargets: realFcmTokens.length,
      notification
    };
  }

  function findRichPatientByRm(noRmRaw: string): {
    core?: ServerPatientRecord;
    rich?: PatientFullRecord;
  } {
    const targetRm = normalizeRm(noRmRaw);
    const core = patientsStore.find((p) => normalizeRm(p.no_rm) === targetRm);
    const rich = fullClinicalPatients.find((p) => normalizeRm(p.no_rm) === targetRm);
    return { core, rich };
  }

  function matchDob(expectedDob: string, providedDob: string): boolean {
    const a = normalizeDob(expectedDob);
    const b = normalizeDob(providedDob);
    return a.length === 10 && a === b;
  }

  function buildDossier(
    noRmRaw: string,
    authMethod: 'rm_dob' | 'google',
    linkedEmail?: string
  ): PatientDossierPayload | null {
    const targetRm = normalizeRm(noRmRaw);
    const { core, rich } = findRichPatientByRm(targetRm);

    if (!core && !rich) return null;

    const baseName = core?.nama || rich?.nama || 'Pasien MYITARU';
    const baseDob = core?.tanggal_lahir || rich?.tanggal_lahir || '1990-01-01';
    const basePenjamin = core?.penjamin || rich?.penjamin || 'Umum / Mandiri';
    const baseNik = core ? core.nik || '' : rich?.nik || '';

    // Collect queues for this patient
    const matchedAppointments = appointmentsStore.filter(
      (a) => normalizeRm(a.no_rm) === targetRm
    );

    const today = new Date().toISOString().split('T')[0];

    // If patient is from core or rich and has no active appointment yet, construct realistic active/latest outpatient queue snapshot
    const activeQueues =
      matchedAppointments.length > 0
        ? matchedAppointments.map((apt, idx) => {
            const poliItem = MASTER_POLIKLINIK.find((m) =>
              apt.poli.toLowerCase().includes(m.kode.toLowerCase()) ||
              apt.poli.toLowerCase().includes(m.nama.toLowerCase().replace('poli ', ''))
            );
            const poliCode = poliItem?.kode || 'POL';
            return {
              id: apt.id,
              poli: apt.poli,
              dokter: apt.dokter,
              tanggal: apt.tanggal,
              jam_praktek: apt.jam_praktek,
              nomor_antrian: apt.nomor_antrian,
              status: apt.status,
              tipe: apt.tipe,
              estimasi_menit:
                apt.status === 'Selesai' || apt.status === 'Panggil' || apt.status === 'Diperiksa'
                  ? 0
                  : (idx + 1) * 12,
              poli_sedang_dipanggil:
                apt.status === 'Diperiksa' || apt.status === 'Panggil'
                  ? apt.nomor_antrian
                  : `${poliCode}-001`
            };
          })
        : rich
        ? [
            {
              id: `APT-${rich.no_rm}`,
              poli: rich.poli_tujuan || rich.resume_medis?.unit_pelayanan || 'Poli Penyakit Dalam',
              dokter: rich.resume_medis?.dokter_dpjp || 'dr. Hendra Wijaya, Sp.PD',
              tanggal: today,
              jam_praktek: '08:00 - 13:00 WIB',
              nomor_antrian: `RJ-${rich.no_rm.slice(-3)}`,
              status: 'Menunggu',
              tipe: rich.resume_medis?.layanan || 'Rawat Jalan',
              estimasi_menit: 15,
              poli_sedang_dipanggil: 'RJ-001'
            }
          ]
        : [];

    // Allergies
    const allergies =
      rich?.allergies && rich.allergies.length > 0
        ? rich.allergies.map((a) => ({
            allergen: a.allergen,
            reaction: a.reaction,
            severity: a.severity
          }))
        : (core?.alergi || []).map((al) => ({
            allergen: al,
            reaction: 'Reaksi alergi tercatat di Rekam Medis',
            severity: 'Moderate'
          }));

    const isDemo = !!rich || DEMO_RMS.has(targetRm);

    // Vitals
    const vitalsLatest =
      rich?.vitals && rich.vitals.length > 0
        ? {
            date: rich.vitals[0].date,
            bp: rich.vitals[0].bp,
            hr: rich.vitals[0].hr,
            temp: rich.vitals[0].temp,
            rr: rich.vitals[0].rr,
            spo2: rich.vitals[0].spo2,
            bb: rich.vitals[0].bb,
            tb: rich.vitals[0].tb
          }
        : isDemo
        ? { date: 'Data contoh', bp: '120/80', hr: '78', temp: '36.6', rr: '18', spo2: '98', bb: '64', tb: '165' }
        : null; // pasien sungguhan tanpa tanda vital tercatat: tidak ditampilkan

    // Problem list
    const problemList =
      rich?.problem_list && rich.problem_list.length > 0
        ? rich.problem_list.map((pr) => ({
            nama: pr.nama,
            kode_icd10: pr.kode_icd10,
            severity: pr.severity,
            status: pr.status
          }))
        : (core?.riwayat_penyakit || []).map((dx) => ({
            nama: dx,
            kode_icd10: '', // belum dikode tenaga kesehatan
            severity: '-',
            status: 'Dilaporkan pasien'
          }));

    // Medications
    const medications =
      rich?.medications && rich.medications.length > 0
        ? rich.medications.map((m) => ({
            name: m.name,
            dose: m.dose,
            frequency: m.frequency,
            status: m.status
          }))
        : core?.no_rm === 'RM-260101-0001'
        ? [
            { name: 'Amlodipine 10 mg Tablet', dose: '10 mg', frequency: '1x1 Malam', status: 'Active' },
            { name: 'Omeprazole 20 mg Kapsul', dose: '20 mg', frequency: '2x1 Sebelum Makan', status: 'Active' }
          ]
        : [];

    // Lab & Radiology results matching RM or sample linked results
    let labRadResults: PatientDossierPayload['labRadResults'] = labRadDataset
      .filter((item) => normalizeRm(item.no_rm) === targetRm)
      .map((item) => ({
        id: item.id,
        jenis: item.jenis,
        pemeriksaan: item.pemeriksaan,
        tanggal: item.tanggal,
        dokter: item.dokter,
        status: item.status,
        hasil: item.hasil,
        loinc: item.loinc
      }));

    // Pasien sungguhan tanpa hasil tercatat: daftar kosong. Akun uji coba: satu hasil contoh berlabel.
    if (labRadResults.length === 0 && isDemo) {
      labRadResults = [
        {
          id: `LAB-${targetRm.slice(-4)}`,
          jenis: 'Lab',
          pemeriksaan: 'Darah Lengkap (DATA CONTOH)',
          tanggal: today,
          dokter: activeQueues[0]?.dokter || 'dr. Hendra Wijaya, Sp.PD',
          status: 'Contoh uji coba',
          hasil: 'Data contoh untuk uji coba aplikasi, bukan hasil pemeriksaan asli.',
          loinc: '58410-2'
        }
      ];
    }

    const dynamicLabs = dynamicLabResultsByRm.get(targetRm) || [];
    if (dynamicLabs.length > 0) {
      const seenIds = new Set(dynamicLabs.map((d) => d.id));
      labRadResults = [...dynamicLabs, ...labRadResults.filter((item) => !seenIds.has(item.id))];
    }

    // Billing computation
    const isBpjsOrInsurance =
      basePenjamin.toLowerCase().includes('bpjs') ||
      basePenjamin.toLowerCase().includes('asuransi') ||
      basePenjamin.toLowerCase().includes('pertamina');

    // Rincian contoh hanya untuk rekam demo bawaan; pasien sungguhan belum punya data tagihan di server.
    const billItems = !isDemo ? [] : [
      { nama: 'Administrasi & Pendaftaran Rekam Medis', kategori: 'Administrasi', nominal: 35000 },
      { nama: `Konsultasi ${activeQueues[0]?.dokter || 'Dokter Spesialis'}`, kategori: 'Jasa Medis', nominal: 250000 },
      { nama: 'Pemeriksaan Laboratorium & Penunjang', kategori: 'Penunjang', nominal: 325000 },
      { nama: 'Resep Obat & Farmasi Rawat Jalan', kategori: 'Farmasi', nominal: 145000 }
    ];
    const totalBiaya = billItems.reduce((acc, item) => acc + item.nominal, 0);
    const ditanggungPenjamin = basePenjamin.toLowerCase().includes('bpjs')
      ? totalBiaya
      : isBpjsOrInsurance
      ? Math.round(totalBiaya * 0.85)
      : 0;
    const sisaTagihan = Math.max(0, totalBiaya - ditanggungPenjamin);
    const billingStatus: PatientDossierPayload['billing']['status'] = billItems.length === 0
      ? 'Belum Ada Tagihan'
      : basePenjamin.toLowerCase().includes('bpjs')
      ? 'Ditanggung BPJS'
      : sisaTagihan === 0
      ? 'Lunas'
      : 'Menunggu Pembayaran';

    // Check inpatient bed
    const activeBed = bedsStore.find((b) => normalizeRm(b.no_rm || '') === targetRm);

    const payload: PatientDossierPayload = {
      patient: {
        id: core?.id || rich?.id || targetRm,
        no_rm: targetRm,
        nama: baseName,
        nik_masked: maskNik(baseNik),
        tanggal_lahir: baseDob,
        jenis_kelamin: core?.jenis_kelamin || rich?.jenis_kelamin || 'L',
        golongan_darah: core?.golongan_darah || rich?.golongan_darah || 'O',
        penjamin: basePenjamin,
        no_bpjs: core?.no_bpjs,
        no_hp: core?.no_hp || rich?.no_hp || '-',
        alamat: core?.alamat || rich?.alamat || '-',
        status: core?.status || rich?.status || 'Rawat Jalan'
      },
      authMethod,
      linkedEmail,
      activeQueues,
      allergies,
      vitalsLatest,
      clinicalResume: rich?.resume_medis || null,
      problemList,
      medications,
      labRadResults,
      billing: {
        invoiceNumber: `INV-${today.replace(/-/g, '')}-${targetRm.slice(-4)}`,
        penjamin: basePenjamin,
        status: billingStatus,
        totalBiaya,
        ditanggungPenjamin,
        sisaTagihan,
        items: billItems
      },
      demo: isDemo,
      inpatientStay: activeBed
        ? {
            bangsal: activeBed.bangsal,
            ruangan: activeBed.ruangan,
            nomor_bed: activeBed.nomor_bed,
            kelas: activeBed.kelas,
            tanggal_masuk: activeBed.tanggal_masuk
          }
        : null
    };
    if (payload.billing.items.length > 0) {
      billingSnapshots.set(payload.billing.invoiceNumber, { no_rm: targetRm, created_at: today, ...payload.billing });
    }
    return payload;
  }

  function issueSession(no_rm: string, authMethod: 'rm_dob' | 'google', email?: string): PatientSession {
    const token = 'pat_' + crypto.randomBytes(20).toString('hex');
    const session: PatientSession = {
      token,
      no_rm: normalizeRm(no_rm),
      authMethod,
      email,
      verifiedAt: new Date().toISOString()
    };
    patientSessions.set(token, session);
    return session;
  }

  registerPatientAccountRoutes(app, {
    patientsStore,
    appointmentsStore,
    bedsStore,
    billingSnapshots,
    resolveSession: resolveSessionFromReq,
    issueSession,
    buildDossier,
    normalizeRm,
    publicOrigin,
    audit: (action, no_rm, ok, details, req) =>
      createAuditLog?.({
        user: no_rm,
        role: 'Pasien Portal',
        action,
        module: 'Portal & App Pasien',
        ip: req.ip || '127.0.0.1',
        status: ok ? 'SUCCESS' : 'FAILED',
        details
      })
  });

  // 1. Public Hospital Catalog (Doctors, Poliklinik, Live Queue Snapshot, Demo Quick Check Samples)
  app.get('/api/public/hospital-catalog', (req, res) => {
    const doctors = SEMUA_DOKTER.map((doc) => {
      const boost = doctorServedBoost.get(doc.id) || 0;
      const served = (doc.pasien_terlayani || 0) + boost;
      const quota = doc.kuota || 30;
      return {
        ...doc,
        pasien_terlayani: served,
        kuota_tersisa: Math.max(0, quota - served)
      };
    });

    const poliQueues = MASTER_POLIKLINIK.map((pol) => {
      const poliKey = pol.nama.replace('Poli ', '').toLowerCase();
      const matchingApts = appointmentsStore.filter(
        (a) => a.poli.toLowerCase().includes(poliKey) || a.nomor_antrian.startsWith(`${pol.kode}-`)
      );
      const activeCall = matchingApts.find((a) => a.status === 'Diperiksa' || a.status === 'Panggil');
      const waiting = matchingApts.filter((a) => a.status === 'Menunggu');
      return {
        id: pol.id,
        kode: pol.kode,
        nama: pol.nama,
        sedangDipanggil: activeCall ? activeCall.nomor_antrian : `${pol.kode}-001`,
        totalMenunggu: waiting.length + 2
      };
    });

    const demoPatients = [
      {
        label: 'Ny. Siti Rahmawati (Poli Penyakit Dalam)',
        no_rm: 'RM-260101-0001',
        tanggal_lahir: '1985-04-23'
      },
      {
        label: 'Tn. Budi Santoso (Kardiologi & DM)',
        no_rm: 'RM-260102-0002',
        tanggal_lahir: '1978-08-15'
      }
    ];

    const firstRich = fullClinicalPatients[0];
    if (firstRich) {
      demoPatients.push({
        label: `${firstRich.nama} (Rekam Medis Lengkap)`,
        no_rm: firstRich.no_rm,
        tanggal_lahir: firstRich.tanggal_lahir
      });
    }

    res.json({
      hospitalName: 'MYITARU SIMK',
      emergencyHotline: '1-500-911',
      poliklinik: MASTER_POLIKLINIK,
      doctors,
      poliQueues,
      demoPatients,
      updatedAt: new Date().toISOString()
    });
  });

  // 1b. Public Queue Status Lookup by Queue Number (Nomor Antrean) or No. RM
  app.get('/api/public/queue-status', (req, res) => {
    const rawQuery = String(req.query.q || '').trim().toUpperCase();

    const poliQueues = MASTER_POLIKLINIK.map((pol) => {
      const poliKey = pol.nama.replace('Poli ', '').toLowerCase();
      const matchingApts = appointmentsStore.filter(
        (a) => a.poli.toLowerCase().includes(poliKey) || a.nomor_antrian.startsWith(`${pol.kode}-`)
      );
      const activeCall = matchingApts.find((a) => a.status === 'Diperiksa' || a.status === 'Panggil');
      const waiting = matchingApts.filter((a) => a.status === 'Menunggu');
      return {
        id: pol.id,
        kode: pol.kode,
        nama: pol.nama,
        sedangDipanggil: activeCall ? activeCall.nomor_antrian : `${pol.kode}-001`,
        totalMenunggu: waiting.length + 2
      };
    });

    const sampleTickets = appointmentsStore.slice(0, 4).map((apt) => ({
      nomor_antrian: apt.nomor_antrian,
      no_rm: apt.no_rm,
      poli: apt.poli
    }));

    if (!rawQuery) {
      return res.json({
        success: true,
        query: '',
        matches: [],
        poliQueues,
        sampleTickets,
        updatedAt: new Date().toISOString()
      });
    }

    const matches = appointmentsStore
      .filter(
        (a) =>
          a.nomor_antrian.toUpperCase().includes(rawQuery) ||
          normalizeRm(a.no_rm).includes(rawQuery)
      )
      .map((apt) => {
        const poliItem = MASTER_POLIKLINIK.find(
          (m) =>
            apt.poli.toLowerCase().includes(m.nama.replace('Poli ', '').toLowerCase()) ||
            apt.nomor_antrian.startsWith(`${m.kode}-`)
        );
        const queueMeta = poliQueues.find((pq) => pq.id === poliItem?.id);
        const sedangDipanggil =
          apt.status === 'Diperiksa' || apt.status === 'Panggil'
            ? apt.nomor_antrian
            : queueMeta?.sedangDipanggil || `${poliItem?.kode || 'RJ'}-001`;

        const waitingAheadList = appointmentsStore.filter(
          (other) =>
            other.poli === apt.poli &&
            other.status === 'Menunggu' &&
            other.nomor_antrian.localeCompare(apt.nomor_antrian) < 0
        );
        const antreanDiDepan =
          apt.status === 'Selesai' || apt.status === 'Diperiksa' || apt.status === 'Panggil'
            ? 0
            : waitingAheadList.length;

        return {
          id: apt.id,
          nomor_antrian: apt.nomor_antrian,
          no_rm: apt.no_rm,
          pasien_nama_masked: maskPatientName(apt.pasien_nama),
          poli: apt.poli,
          dokter: apt.dokter,
          tanggal: apt.tanggal,
          jam_praktek: apt.jam_praktek,
          status: apt.status,
          tipe: apt.tipe,
          sedang_dipanggil: sedangDipanggil,
          antrean_di_depan: antreanDiDepan,
          estimasi_menit:
            apt.status === 'Selesai'
              ? 0
              : apt.status === 'Diperiksa' || apt.status === 'Panggil'
              ? 0
              : (antreanDiDepan + 1) * 10
        };
      });

    return res.json({
      success: true,
      query: rawQuery,
      matches,
      poliQueues,
      sampleTickets,
      updatedAt: new Date().toISOString()
    });
  });

  // 2. Patient Verification via No. RM + Tanggal Lahir
  app.post('/api/patient/verify', (req, res) => {
    try {
      const { no_rm, tanggal_lahir } = req.body || {};
      if (!no_rm || !tanggal_lahir) {
        return res.status(400).json({
          success: false,
          message: 'Nomor Rekam Medis (No. RM) dan Tanggal Lahir wajib diisi.'
        });
      }

      const targetRm = normalizeRm(no_rm);
      const { core, rich } = findRichPatientByRm(targetRm);

      if (!core && !rich) {
        return res.status(404).json({
          success: false,
          message: `Nomor Rekam Medis ${targetRm} tidak ditemukan dalam sistem kami.`
        });
      }

      const expectedDob = core?.tanggal_lahir || rich?.tanggal_lahir || '';
      if (!matchDob(expectedDob, tanggal_lahir)) {
        createAuditLog?.({
          user: `Patient:${targetRm}`,
          role: 'Pasien Mobile',
          action: 'PATIENT_VERIFY_FAILED',
          module: 'Aplikasi Pasien',
          ip: req.ip || '127.0.0.1',
          status: 'WARNING',
          details: `Percobaan verifikasi No. RM ${targetRm} dengan tanggal lahir tidak cocok.`
        });

        return res.status(401).json({
          success: false,
          message: 'Tanggal lahir tidak sesuai dengan Nomor Rekam Medis tersebut.'
        });
      }

      const session = issueSession(targetRm, 'rm_dob');
      const dossier = buildDossier(targetRm, 'rm_dob');

      createAuditLog?.({
        user: dossier?.patient.nama || targetRm,
        role: 'Pasien Mobile',
        action: 'PATIENT_VERIFY_RM_DOB',
        module: 'Aplikasi Pasien',
        ip: req.ip || '127.0.0.1',
        status: 'SUCCESS',
        details: `Verifikasi pasien berhasil untuk No. RM ${targetRm}.`
      });

      return res.json({
        success: true,
        token: session.token,
        authMethod: 'rm_dob',
        dossier
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memverifikasi data pasien.'
      });
    }
  });

  // 3. Google Sign-In Session & Account Linking for Mobile Patient App
  app.post('/api/patient/google-session', (req, res) => {
    try {
      const { email, displayName, linkNoRm, linkTanggalLahir, useDemoSample } = req.body || {};

      if (!email || typeof email !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Email akun Google terautentikasi wajib tersedia.'
        });
      }

      const normalizedEmail = email.trim().toLowerCase();

      // Case A: User wants to bind a specific No. RM + DOB to this Google email
      if (linkNoRm && linkTanggalLahir) {
        const targetRm = normalizeRm(linkNoRm);
        const { core, rich } = findRichPatientByRm(targetRm);
        if (!core && !rich) {
          return res.status(404).json({
            success: false,
            message: `No. RM ${targetRm} tidak ditemukan.`
          });
        }
        const expectedDob = core?.tanggal_lahir || rich?.tanggal_lahir || '';
        if (!matchDob(expectedDob, linkTanggalLahir)) {
          return res.status(401).json({
            success: false,
            message: 'Tanggal lahir tidak sesuai untuk menautkan No. RM ke akun Google ini.'
          });
        }
        googlePatientLinks.set(normalizedEmail, targetRm);
      } else if (useDemoSample && !googlePatientLinks.has(normalizedEmail)) {
        googlePatientLinks.set(normalizedEmail, 'RM-260101-0001');
      }

      const linkedRm = googlePatientLinks.get(normalizedEmail);
      if (!linkedRm) {
        // Also check if someone booked with this exact email earlier or create/offer linking prompt
        return res.json({
          success: true,
          linked: false,
          email: normalizedEmail,
          displayName: displayName || normalizedEmail.split('@')[0],
          message: 'Akun Google terverifikasi. Hubungkan No. RM Anda atau buat profil pasien baru.'
        });
      }

      const session = issueSession(linkedRm, 'google', normalizedEmail);
      const dossier = buildDossier(linkedRm, 'google', normalizedEmail);

      return res.json({
        success: true,
        linked: true,
        token: session.token,
        authMethod: 'google',
        dossier
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal menghubungkan sesi Google pasien.'
      });
    }
  });

  // 4. Refresh Verified Patient Dossier
  app.get('/api/patient/dossier', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const queryToken = String(req.query.token || '').trim();
    const token = bearer || queryToken;

    const session = patientSessions.get(token);
    if (!session) {
      return res.status(401).json({
        success: false,
        message: 'Sesi verifikasi pasien tidak valid atau telah berakhir. Silakan verifikasi ulang.'
      });
    }

    const dossier = buildDossier(session.no_rm, session.authMethod, session.email);
    if (!dossier) {
      return res.status(404).json({
        success: false,
        message: 'Data rekam medis pasien tidak ditemukan.'
      });
    }

    return res.json({
      success: true,
      dossier
    });
  });

  // 5. Public & Mobile Patient Online Appointment Booking
  // Gambar QR (PNG) untuk kode verifikasi yang sah; dipakai sebagai lampiran WhatsApp.
  app.get('/api/public/qr/:code', async (req, res) => {
    const code = String(req.params.code || '').replace(/\.png$/i, '').toUpperCase();
    if (!verifyVerificationCode(code).valid) {
      return res.status(404).json({ success: false, message: 'Kode QR tidak valid.' });
    }
    const png = await qrPng(buildVerifyUrl(code, publicOrigin(req)));
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.send(Buffer.from(png));
  });

  // Kirim rincian tagihan + QR verifikasi tagihan ke WhatsApp pasien yang sedang login.
  app.post('/api/patient/billing/whatsapp', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = patientSessions.get(token);
    if (!session) {
      return res.status(401).json({ success: false, message: 'Sesi pasien tidak valid. Silakan verifikasi ulang.' });
    }
    const dossier = buildDossier(session.no_rm, session.authMethod, session.email);
    if (!dossier) {
      return res.status(404).json({ success: false, message: 'Data rekam medis pasien tidak ditemukan.' });
    }
    if (dossier.billing.items.length === 0) {
      return res.status(404).json({ success: false, message: 'Belum ada tagihan untuk dikirim.' });
    }
    const { core, rich } = findRichPatientByRm(session.no_rm);
    const phone = core?.no_hp || (rich as any)?.no_hp;
    if (!normalizeWhatsAppNumber(phone)) {
      return res.status(400).json({ success: false, message: 'Nomor WhatsApp pasien belum terdaftar atau tidak valid.' });
    }

    const origin = publicOrigin(req);
    const code = makeVerificationCode('PAY', dossier.billing.invoiceNumber);
    const whatsapp = await sendWhatsApp({
      to: phone,
      message: billingMessage({
        nama: dossier.patient?.nama || core?.nama || 'Pasien',
        no_rm: session.no_rm,
        ...dossier.billing,
        verifyUrl: buildVerifyUrl(code, origin)
      }),
      imageUrl: `${origin}/api/public/qr/${code}.png`
    });

    createAuditLog?.({
      user: session.no_rm,
      role: 'Pasien Portal',
      action: 'BILLING_WHATSAPP',
      module: 'Portal & App Pasien',
      ip: req.ip || '127.0.0.1',
      status: whatsapp.sent ? 'SUCCESS' : 'FAILED',
      details: `Kirim QR tagihan ${dossier.billing.invoiceNumber} via WhatsApp: ${whatsapp.status}.`
    });

    return res.status(whatsapp.sent ? 200 : 502).json({
      success: whatsapp.sent,
      message: whatsapp.sent ? 'QR tagihan terkirim ke WhatsApp Anda.' : whatsapp.detail,
      whatsapp
    });
  });

  app.post('/api/patient/appointments', async (req, res) => {
    try {
      const {
        nama,
        no_rm,
        tanggal_lahir,
        nik,
        no_hp,
        poli_id,
        poli_nama,
        dokter_id,
        dokter_nama,
        tanggal,
        jam_praktek,
        penjamin,
        keluhan,
        google_email,
        turnstileToken,
        cabang_id
      } = req.body || {};

      const cabangId = resolveBranchId(cabang_id);
      if (!cabangId) {
        return res.status(400).json({ success: false, message: 'Cabang tujuan tidak valid atau sedang tidak aktif.' });
      }

      // Pasien yang sudah login (sesi sah untuk No. RM yang sama) tidak perlu captcha lagi.
      const activeSession = resolveSessionFromReq(req);
      const sessionOwnsRm = !!activeSession && !!no_rm && normalizeRm(no_rm) === activeSession.no_rm;
      const captcha = sessionOwnsRm
        ? { success: true }
        : await verifyTurnstile(turnstileToken, clientIp(req.headers as any), 'patient_booking');
      if (!captcha.success) {
        return res.status(403).json({
          success: false,
          message: 'Verifikasi keamanan (Cloudflare Turnstile) gagal. Muat ulang verifikasi lalu coba lagi.'
        });
      }

      if (!poli_nama || !dokter_nama) {
        return res.status(400).json({
          success: false,
          message: 'Poliklinik dan dokter tujuan wajib dipilih.'
        });
      }

      let resolvedRm = no_rm ? normalizeRm(no_rm) : '';
      let resolvedDob = normalizeDob(tanggal_lahir || '1992-05-14');
      let resolvedName = String(nama || '').trim();
      let isNewPatient = false;

      if (resolvedRm) {
        const { core, rich } = findRichPatientByRm(resolvedRm);
        if (core || rich) {
          resolvedName = resolvedName || core?.nama || rich?.nama || 'Pasien Terdaftar';
          resolvedDob = core?.tanggal_lahir || rich?.tanggal_lahir || resolvedDob;
        } else {
          // New patient entry using provided or generated RM
          const newPatient: ServerPatientRecord = {
            id: `p-${Date.now()}`,
            no_rm: resolvedRm,
            nik: String(nik || `3171${Math.floor(100000000000 + Math.random() * 899999999999)}`),
            nama: resolvedName || 'Pasien Baru Online',
            tanggal_lahir: resolvedDob,
            jenis_kelamin: 'L',
            alamat: 'Pendaftaran Online Portal MYITARU',
            no_hp: String(no_hp || '081200000000'),
            golongan_darah: 'O',
            penjamin: String(penjamin || 'Umum / Mandiri'),
            status: 'Rawat Jalan',
            alergi: [],
            riwayat_penyakit: keluhan ? [String(keluhan)] : [],
            created_at: new Date().toISOString()
          };
          patientsStore.unshift(newPatient);
          isNewPatient = true;
        }
      } else {
        if (!resolvedName || !tanggal_lahir) {
          return res.status(400).json({
            success: false,
            message: 'Untuk pasien baru, Nama Lengkap dan Tanggal Lahir wajib diisi.'
          });
        }
        const now = new Date();
        const yy = String(now.getFullYear()).slice(-2);
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        const seq = String(patientsStore.length + 101).padStart(4, '0');
        resolvedRm = `RM-${yy}${mm}${dd}-${seq}`;

        const newPatient: ServerPatientRecord = {
          id: `p-${Date.now()}`,
          no_rm: resolvedRm,
          nik: String(nik || `3171${Math.floor(100000000000 + Math.random() * 899999999999)}`),
          nama: resolvedName,
          tanggal_lahir: resolvedDob,
          jenis_kelamin: 'L',
          alamat: 'Pendaftaran Online Portal MYITARU',
          no_hp: String(no_hp || '081200000000'),
          golongan_darah: 'O',
          penjamin: String(penjamin || 'Umum / Mandiri'),
          status: 'Rawat Jalan',
          alergi: [],
          riwayat_penyakit: keluhan ? [String(keluhan)] : [],
          created_at: new Date().toISOString()
        };
        patientsStore.unshift(newPatient);
        isNewPatient = true;
      }

      if (google_email && typeof google_email === 'string') {
        googlePatientLinks.set(google_email.trim().toLowerCase(), resolvedRm);
      }

      const poliObj = MASTER_POLIKLINIK.find((p) => p.id === poli_id || p.nama === poli_nama);
      const poliKode = poliObj?.kode || 'RJ';
      const existingForPoli = appointmentsStore.filter((a) =>
        a.nomor_antrian.startsWith(`${poliKode}-`)
      ).length;
      const nomorAntrian = `${poliKode}-${String(existingForPoli + 2).padStart(3, '0')}`;

      const targetDate = tanggal ? normalizeDob(tanggal) : new Date().toISOString().split('T')[0];

      const newApt: ServerAppointmentRecord = {
        id: `apt-${Date.now()}`,
        pasien_id: resolvedRm,
        pasien_nama: resolvedName,
        no_rm: resolvedRm,
        poli: String(poli_nama),
        dokter: String(dokter_nama),
        tanggal: targetDate,
        jam_praktek: String(jam_praktek || '08:00 - 13:00 WIB'),
        nomor_antrian: nomorAntrian,
        status: 'Menunggu',
        tipe: 'Rawat Jalan',
        keluhan: keluhan ? String(keluhan).slice(0, 500) : undefined,
        sumber: 'online',
        cabang_id: cabangId,
        created_at: new Date().toISOString()
      };
      appointmentsStore.unshift(newApt);

      if (dokter_id) {
        doctorServedBoost.set(dokter_id, (doctorServedBoost.get(dokter_id) || 0) + 1);
      }

      const authMethod: 'rm_dob' | 'google' = google_email ? 'google' : 'rm_dob';
      const session = issueSession(resolvedRm, authMethod, google_email);
      const dossier = buildDossier(resolvedRm, authMethod, google_email);

      createAuditLog?.({
        user: resolvedName,
        role: 'Pasien Portal',
        action: 'ONLINE_APPOINTMENT_BOOKING',
        module: 'Portal & App Pasien',
        ip: req.ip || '127.0.0.1',
        status: 'SUCCESS',
        details: `Booking online ${nomorAntrian} (${poli_nama} · ${dokter_nama}) untuk No. RM ${resolvedRm}.`
      });

      const booking = {
        no_rm: resolvedRm,
        tanggal_lahir: resolvedDob,
        nama: resolvedName,
        nomor_antrian: nomorAntrian,
        poli: String(poli_nama),
        dokter: String(dokter_nama),
        tanggal: targetDate,
        jam_praktek: newApt.jam_praktek,
        penjamin: String(penjamin || 'Umum / Mandiri')
      };

      // Konfirmasi via bot WhatsApp hanya ke nomor yang diisi pasien sendiri.
      const whatsapp: WhatsAppResult = no_hp
        ? await sendWhatsApp({ to: no_hp, message: bookingMessage({ ...booking, isNewPatient }) })
        : { sent: false, status: 'invalid_number', detail: 'Nomor WhatsApp tidak diisi.' };

      return res.status(201).json({
        success: true,
        message: 'Janji temu berhasil dibuat dan nomor antrean telah diterbitkan.',
        booking: { ...booking, is_new_patient: isNewPatient },
        whatsapp,
        token: session.token,
        dossier
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memproses pendaftaran janji temu.'
      });
    }
  });

  // 6. Register or Update Patient FCM Device Token & Notification Preferences
  app.post('/api/patient/fcm-token', (req, res) => {
    const session = resolveSessionFromReq(req);
    if (!session) {
      return res.status(401).json({
        success: false,
        message: 'Sesi pasien tidak valid. Silakan verifikasi ulang.'
      });
    }

    const {
      token: fcmToken,
      mode = 'realtime_sse_fallback',
      platform = 'web',
      queueAlertsEnabled = true,
      labAlertsEnabled = true
    } = req.body || {};

    if (!fcmToken || typeof fcmToken !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Token FCM perangkat wajib disertakan.'
      });
    }

    const targetRm = normalizeRm(session.no_rm);
    const currentTokens = fcmTokensByRm.get(targetRm) || [];
    const updatedRecord: ServerFcmTokenRecord = {
      token: fcmToken.slice(0, 512),
      no_rm: targetRm,
      mode: mode === 'fcm_web_push' ? 'fcm_web_push' : 'realtime_sse_fallback',
      platform: ['web', 'pwa', 'android', 'ios'].includes(platform) ? platform : 'web',
      queueAlertsEnabled: queueAlertsEnabled !== false,
      labAlertsEnabled: labAlertsEnabled !== false,
      active: true,
      updatedAt: new Date().toISOString()
    };

    const filtered = currentTokens.filter((t) => t.token !== updatedRecord.token);
    fcmTokensByRm.set(targetRm, [updatedRecord, ...filtered].slice(0, 10));

    return res.json({
      success: true,
      record: updatedRecord
    });
  });

  // 7. Deactivate FCM Device Token on Patient Logout
  app.delete('/api/patient/fcm-token', (req, res) => {
    const session = resolveSessionFromReq(req);
    if (!session) {
      return res.status(401).json({ success: false, message: 'Sesi pasien tidak valid.' });
    }
    const targetRm = normalizeRm(session.no_rm);
    const { token: fcmToken } = req.body || {};
    const currentTokens = fcmTokensByRm.get(targetRm) || [];
    const nextTokens = fcmToken
      ? currentTokens.map((t) => (t.token === fcmToken ? { ...t, active: false } : t))
      : currentTokens.map((t) => ({ ...t, active: false }));
    fcmTokensByRm.set(targetRm, nextTokens);
    return res.json({ success: true });
  });

  // 8. List Patient Real-Time Notifications & Active Preferences
  app.get('/api/patient/notifications', (req, res) => {
    const session = resolveSessionFromReq(req);
    if (!session) {
      return res.status(401).json({ success: false, message: 'Sesi pasien tidak valid.' });
    }
    const targetRm = normalizeRm(session.no_rm);
    const notifications = notificationsByRm.get(targetRm) || [];
    const tokens = (fcmTokensByRm.get(targetRm) || []).filter((t) => t.active);

    return res.json({
      success: true,
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
      registeredDevices: tokens.length,
      preferences: {
        queueAlertsEnabled: tokens[0]?.queueAlertsEnabled ?? true,
        labAlertsEnabled: tokens[0]?.labAlertsEnabled ?? true
      }
    });
  });

  // 9. Mark Patient Notification(s) Read
  app.post('/api/patient/notifications/read', (req, res) => {
    const session = resolveSessionFromReq(req);
    if (!session) {
      return res.status(401).json({ success: false, message: 'Sesi pasien tidak valid.' });
    }
    const targetRm = normalizeRm(session.no_rm);
    const { id, markAll } = req.body || {};
    const current = notificationsByRm.get(targetRm) || [];
    const updated = current.map((n) => {
      if (markAll || (id && n.id === id)) {
        return { ...n, read: true };
      }
      return n;
    });
    notificationsByRm.set(targetRm, updated);

    return res.json({
      success: true,
      unreadCount: updated.filter((n) => !n.read).length
    });
  });

  // 10. Real-Time SSE Notification Stream for PatientMobileApp
  app.get('/api/patient/notifications/stream', (req, res) => {
    const session = resolveSessionFromReq(req);
    if (!session) {
      return res.status(401).json({ success: false, message: 'Sesi pasien tidak valid.' });
    }
    const targetRm = normalizeRm(session.no_rm);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    let listeners = sseClientsByRm.get(targetRm);
    if (!listeners) {
      listeners = new Set();
      sseClientsByRm.set(targetRm, listeners);
    }
    listeners.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      listeners?.delete(res);
    });
  });

  // Helper to apply queue call or lab ready state into backend stores
  function applyClinicalEventToStores(params: {
    no_rm: string;
    type: 'queue_call' | 'lab_ready';
    nomor_antrian?: string;
    poli?: string;
    dokter?: string;
    lab_order_id?: string;
    pemeriksaan?: string;
    hasil?: string;
    loinc?: string;
  }) {
    const targetRm = normalizeRm(params.no_rm);
    const dossier = buildDossier(targetRm, 'rm_dob');
    const today = new Date().toISOString().split('T')[0];

    if (params.type === 'queue_call') {
      const targetApt = appointmentsStore.find((a) => normalizeRm(a.no_rm) === targetRm);
      const nomor = params.nomor_antrian || targetApt?.nomor_antrian || dossier?.activeQueues[0]?.nomor_antrian || 'RJ-001';
      const poli = params.poli || targetApt?.poli || dossier?.activeQueues[0]?.poli || 'Poli Penyakit Dalam';
      const dokter = params.dokter || targetApt?.dokter || dossier?.activeQueues[0]?.dokter || 'dr. Hendra Wijaya, Sp.PD';

      if (targetApt) {
        targetApt.status = 'Panggil';
        if (params.nomor_antrian) targetApt.nomor_antrian = params.nomor_antrian;
        if (params.poli) targetApt.poli = params.poli;
        if (params.dokter) targetApt.dokter = params.dokter;
      } else {
        appointmentsStore.unshift({
          id: `apt-call-${Date.now()}`,
          pasien_id: dossier?.patient.id || targetRm,
          pasien_nama: dossier?.patient.nama || 'Pasien MYITARU',
          no_rm: targetRm,
          poli,
          dokter,
          tanggal: today,
          jam_praktek: '08:00 - 13:00 WIB',
          nomor_antrian: nomor,
          status: 'Panggil',
          tipe: 'Rawat Jalan',
          created_at: new Date().toISOString()
        });
      }

      return {
        title: `Antrean ${nomor} Akan Dipanggil!`,
        body: `Silakan bersiap menuju ${poli} (${dokter}). Nomor Anda sedang dipanggil di ruang periksa.`,
        poli,
        nomor_antrian: nomor
      };
    }

    const labId = params.lab_order_id || `LAB-${Date.now().toString().slice(-6)}`;
    const pemeriksaan = params.pemeriksaan || 'Panel Darah Lengkap & Kimia Klinik (Tervalidasi Sp.PK)';
    const dokter = params.dokter || 'dr. Ratna Dewi, Sp.PK';
    const hasil =
      params.hasil ||
      'Hasil pemeriksaan laboratorium telah selesai diverifikasi dan ditandatangani secara digital oleh Dokter Sp.PK. Silakan buka tab Hasil Lab & Radiologi.';

    const existingLabs = dynamicLabResultsByRm.get(targetRm) || [];
    const newLabEntry = {
      id: labId,
      jenis: 'Lab',
      pemeriksaan,
      tanggal: today,
      dokter,
      status: 'Tervalidasi',
      hasil,
      loinc: params.loinc || '58410-2'
    };
    dynamicLabResultsByRm.set(targetRm, [newLabEntry, ...existingLabs.filter((l) => l.id !== labId)]);

    return {
      title: `Hasil Laboratorium Tersedia (${labId})`,
      body: `${pemeriksaan} telah selesai divalidasi oleh ${dokter}. Ketuk untuk melihat laporan lengkap.`,
      lab_order_id: labId
    };
  }

  // 11. Patient-Triggered Live Simulation Test for FCM & Real-Time Alerts
  app.post('/api/patient/notifications/test', async (req, res) => {
    const session = resolveSessionFromReq(req);
    if (!session) {
      return res.status(401).json({ success: false, message: 'Sesi pasien tidak valid.' });
    }
    const { type } = req.body || {};
    if (type !== 'queue_call' && type !== 'lab_ready') {
      return res.status(400).json({
        success: false,
        message: "Tipe simulasi harus 'queue_call' atau 'lab_ready'."
      });
    }

    const applied = applyClinicalEventToStores({
      no_rm: session.no_rm,
      type
    });

    const result = await dispatchPatientNotification({
      no_rm: session.no_rm,
      type,
      title: applied.title,
      body: applied.body,
      poli: applied.poli,
      nomor_antrian: applied.nomor_antrian,
      lab_order_id: applied.lab_order_id,
      force: true
    });

    return res.json({
      success: true,
      ...result
    });
  });

  // 12b. Broadcast notifikasi APAM dari aplikasi inti (in-app; opsional salinan WA untuk 1 pasien)
  app.post('/api/v1/patient-notifications/broadcast', async (req, res) => {
    const { title, body, target, no_rm, whatsapp } = req.body || {};
    const t = typeof title === 'string' ? title.trim() : '';
    const b = typeof body === 'string' ? body.trim() : '';
    if (!t || !b) return res.status(400).json({ success: false, message: 'Judul dan isi notifikasi wajib diisi.' });
    if (target !== 'rm' && target !== 'all') {
      return res.status(400).json({ success: false, message: "target harus 'rm' atau 'all'." });
    }

    if (target === 'rm') {
      const rm = normalizeRm(String(no_rm || ''));
      const { core, rich } = findRichPatientByRm(rm);
      if (!rm || (!core && !rich)) return res.status(404).json({ success: false, message: 'Pasien dengan No. RM tersebut tidak ditemukan.' });
      const result = await dispatchPatientNotification({ no_rm: rm, type: 'system', title: t, body: b, force: true });
      let wa: WhatsAppResult | undefined;
      if (whatsapp === true) {
        wa = await sendWhatsApp({ to: core?.no_hp || (rich as any)?.no_hp, message: `*${t}*\n\n${b}\n\n_MYITARU_` });
      }
      return res.json({ success: true, recipients: 1, delivered_realtime: result.deliveredSse, whatsapp: wa });
    }

    const rms = Array.from(new Set(patientsStore.map((p) => normalizeRm(p.no_rm)).filter(Boolean))).slice(0, 2000);
    let realtime = 0;
    for (const rm of rms) {
      const r = await dispatchPatientNotification({ no_rm: rm, type: 'system', title: t, body: b, force: true });
      realtime += r.deliveredSse;
    }
    res.json({ success: true, recipients: rms.length, delivered_realtime: realtime });
  });

  // 12. SIMK Staff Dispatch Endpoint (Called from Outpatient Queue Call & Lab Sp.PK Validation)
  app.post('/api/v1/patient-notifications/dispatch', async (req, res) => {
    try {
      const {
        no_rm,
        type,
        nomor_antrian,
        poli,
        dokter,
        lab_order_id,
        pemeriksaan,
        hasil,
        loinc
      } = req.body || {};

      if (!no_rm || (type !== 'queue_call' && type !== 'lab_ready')) {
        return res.status(400).json({
          success: false,
          message: "no_rm dan type ('queue_call' | 'lab_ready') wajib disertakan."
        });
      }

      const applied = applyClinicalEventToStores({
        no_rm,
        type,
        nomor_antrian,
        poli,
        dokter,
        lab_order_id,
        pemeriksaan,
        hasil,
        loinc
      });

      const result = await dispatchPatientNotification({
        no_rm,
        type,
        title: applied.title,
        body: applied.body,
        poli: applied.poli,
        nomor_antrian: applied.nomor_antrian,
        lab_order_id: applied.lab_order_id
      });

      createAuditLog?.({
        user: dokter || 'Staff Klinis SIMK',
        role: 'Klinis SIMK',
        action: type === 'queue_call' ? 'FCM_QUEUE_CALL_DISPATCH' : 'FCM_LAB_READY_DISPATCH',
        module: 'FCM Notifikasi Pasien',
        ip: req.ip || '127.0.0.1',
        status: 'SUCCESS',
        details: `Notifikasi real-time (${type}) dikirim ke No. RM ${normalizeRm(no_rm)}.`
      });

      return res.json({
        success: true,
        ...result
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal mengirim notifikasi pasien.'
      });
    }
  });
}

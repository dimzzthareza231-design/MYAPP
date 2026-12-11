/**
 * Multi-cabang + Command Center.
 *
 * GET  /api/public/branches                 → cabang aktif (untuk pilihan booking web publik)
 * GET  /api/v1/branches                     → semua cabang
 * POST /api/v1/branches, PUT /api/v1/branches/:id  → kelola cabang (admin)
 * POST /api/v1/branches/transfer            → pindahkan janji temu pasien ke cabang lain (dicatat audit)
 * GET  /api/v1/command-center?cabang=ALL|id → ringkasan operasional real-time dari data sistem (tanpa angka contoh)
 *
 * Data lama tanpa cabang dianggap milik cabang utama (DEFAULT_BRANCH_ID).
 */
import type express from 'express';
import type { PatientAccountContext } from './patientAccountRoutes';
import type { Checkpoint } from './intakeRoutes';
import type { ServerAppointmentRecord } from './patientPortalService';
import { persistArray } from './persistence';
import { HOSPITAL_BRANCHES } from '../data/hospitalPublicCatalog';

export const DEFAULT_BRANCH_ID = 'MYI-JKT';
const ADMIN_ROLES = ['super_admin', 'admin'];

export interface Branch {
  id: string;
  name: string;
  city: string;
  address: string;
  emergencyPhone: string;
  appointmentPhone: string;
  whatsappPhone: string;
  bedsCount: number;
  accreditation: string;
  hours: string;
  aktif: boolean;
}

const text = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const todayJakarta = (ms = Date.now()) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

export const branchOf = (rec: { cabang_id?: string }) => rec.cabang_id || DEFAULT_BRANCH_ID;

let branchesRef: Branch[] = [];
/** Cabang aktif yang valid (dipakai validasi booking). */
export function resolveBranchId(raw: unknown): string | null {
  const id = text(raw, 40);
  if (!id) return DEFAULT_BRANCH_ID;
  const list = branchesRef.length ? branchesRef : HOSPITAL_BRANCHES.map((b) => ({ ...b, aktif: true }));
  return list.some((b) => b.id === id && b.aktif) ? id : null;
}

interface Deps {
  listCheckpoints: () => Checkpoint[];
}

export function registerBranchRoutes(app: express.Express, ctx: PatientAccountContext, deps: Deps) {
  const { appointmentsStore, patientsStore, bedsStore } = ctx;
  const branches = persistArray<Branch>('inti.branches', 'inti', HOSPITAL_BRANCHES.map((b) => ({ ...b, aktif: true })));
  branchesRef = branches;

  const isAdmin = (req: express.Request) => !req.staff || ADMIN_ROLES.includes(req.staff.roleId);
  const who = (req: express.Request) => (req.staff ? `${req.staff.nama} (${req.staff.username})` : 'Petugas');

  app.get('/api/public/branches', (_req, res) => {
    res.json({
      success: true,
      branches: branches.filter((b) => b.aktif).map(({ id, name, city, address, hours }) => ({ id, name, city, address, hours })),
    });
  });

  app.get('/api/v1/branches', (_req, res) => res.json({ success: true, branches }));

  app.post('/api/v1/branches', (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ success: false, message: 'Hanya admin yang bisa menambah cabang.' });
    const b = req.body || {};
    const id = text(b.id, 20).toUpperCase();
    if (!/^[A-Z0-9-]{3,20}$/.test(id)) return res.status(400).json({ success: false, message: 'Kode cabang 3–20 karakter (huruf besar, angka, -).' });
    if (branches.some((x) => x.id === id)) return res.status(409).json({ success: false, message: 'Kode cabang sudah dipakai.' });
    if (!text(b.name)) return res.status(400).json({ success: false, message: 'Nama cabang wajib diisi.' });
    const branch: Branch = {
      id,
      name: text(b.name, 120),
      city: text(b.city, 80),
      address: text(b.address, 300),
      emergencyPhone: text(b.emergencyPhone, 40),
      appointmentPhone: text(b.appointmentPhone, 40),
      whatsappPhone: text(b.whatsappPhone, 40),
      bedsCount: Math.max(0, Math.round(Number(b.bedsCount) || 0)),
      accreditation: text(b.accreditation, 120),
      hours: text(b.hours, 160),
      aktif: b.aktif !== false,
    };
    branches.push(branch);
    ctx.audit?.('BRANCH_CREATE', '-', true, `Cabang ${id} (${branch.name}) ditambahkan oleh ${who(req)}.`, req);
    res.status(201).json({ success: true, branch });
  });

  app.put('/api/v1/branches/:id', (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ success: false, message: 'Hanya admin yang bisa mengubah cabang.' });
    const branch = branches.find((x) => x.id === req.params.id);
    if (!branch) return res.status(404).json({ success: false, message: 'Cabang tidak ditemukan.' });
    const b = req.body || {};
    for (const k of ['name', 'city', 'address', 'emergencyPhone', 'appointmentPhone', 'whatsappPhone', 'accreditation', 'hours'] as const) {
      if (b[k] !== undefined) branch[k] = text(b[k], k === 'address' ? 300 : 160);
    }
    if (b.bedsCount !== undefined) branch.bedsCount = Math.max(0, Math.round(Number(b.bedsCount) || 0));
    if (b.aktif !== undefined) {
      if (!b.aktif && branches.filter((x) => x.aktif).length <= 1) {
        return res.status(400).json({ success: false, message: 'Minimal satu cabang harus aktif.' });
      }
      branch.aktif = !!b.aktif;
    }
    ctx.audit?.('BRANCH_UPDATE', '-', true, `Cabang ${branch.id} diubah oleh ${who(req)}.`, req);
    res.json({ success: true, branch });
  });

  app.post('/api/v1/branches/transfer', (req, res) => {
    const apt = appointmentsStore.find((a) => a.id === req.body?.appointment_id);
    const ke = text(req.body?.ke_cabang, 40);
    const alasan = text(req.body?.alasan, 300);
    if (!apt) return res.status(404).json({ success: false, message: 'Janji temu tidak ditemukan.' });
    if (!branches.some((b) => b.id === ke && b.aktif)) return res.status(400).json({ success: false, message: 'Cabang tujuan tidak valid atau tidak aktif.' });
    if (ke === branchOf(apt)) return res.status(400).json({ success: false, message: 'Pasien sudah terdaftar di cabang tersebut.' });
    if (alasan.length < 5) return res.status(400).json({ success: false, message: 'Tuliskan alasan pemindahan (minimal 5 karakter).' });
    if (apt.status === 'Selesai' || apt.status === 'Dibatalkan') return res.status(409).json({ success: false, message: `Janji temu berstatus "${apt.status}".` });
    const dari = branchOf(apt);
    apt.cabang_id = ke;
    apt.riwayat_cabang = [...(apt.riwayat_cabang || []), { dari, ke, alasan, oleh: who(req), pada: new Date().toISOString() }];
    ctx.audit?.('BRANCH_TRANSFER', apt.no_rm, true, `Antrean ${apt.nomor_antrian} dipindah ${dari} → ${ke}: ${alasan}`, req);
    res.json({ success: true, appointment: { id: apt.id, cabang_id: apt.cabang_id, riwayat_cabang: apt.riwayat_cabang } });
  });

  // --- Command Center ----------------------------------------------------------------------

  function summarize(list: ServerAppointmentRecord[]) {
    const aktif = list.filter((a) => a.status !== 'Dibatalkan');
    return {
      total: aktif.length,
      menunggu: aktif.filter((a) => a.status === 'Menunggu').length,
      dipanggil: aktif.filter((a) => a.status === 'Panggil').length,
      diperiksa: aktif.filter((a) => a.status === 'Diperiksa').length,
      selesai: aktif.filter((a) => a.status === 'Selesai').length,
      dibatalkan: list.length - aktif.length,
      online: aktif.filter((a) => a.sumber === 'online').length,
      sudah_checkin: aktif.filter((a) => a.checked_in_at).length,
      online_belum_datang: aktif.filter((a) => a.sumber === 'online' && !a.checked_in_at && a.status === 'Menunggu').length,
      igd: aktif.filter((a) => a.tipe === 'IGD').length,
    };
  }

  app.get('/api/v1/command-center', (req, res) => {
    const scope = text(req.query.cabang, 40) || 'ALL';
    if (scope !== 'ALL' && !branches.some((b) => b.id === scope)) return res.status(404).json({ success: false, message: 'Cabang tidak ditemukan.' });
    const today = todayJakarta();
    const inScope = <T extends { cabang_id?: string }>(x: T) => scope === 'ALL' || branchOf(x) === scope;

    const todayApts = appointmentsStore.filter((a) => a.tanggal === today);
    const days = Array.from({ length: 7 }, (_, i) => todayJakarta(Date.now() - (6 - i) * 86400_000));

    const perBranch = branches.map((b) => {
      const apts = todayApts.filter((a) => branchOf(a) === b.id);
      const beds = bedsStore.filter((x) => branchOf(x as { cabang_id?: string }) === b.id);
      const terisi = beds.filter((x) => /terisi|occupied|dipakai/i.test(x.status)).length;
      return {
        id: b.id,
        name: b.name,
        city: b.city,
        aktif: b.aktif,
        antrean: summarize(apts),
        bed: { tercatat: beds.length, terisi, kapasitas_terdaftar: b.bedsCount },
        tren_7_hari: days.map((d) => ({ tanggal: d, kunjungan: appointmentsStore.filter((a) => a.tanggal === d && a.status !== 'Dibatalkan' && branchOf(a) === b.id).length })),
      };
    });

    const scopedApts = todayApts.filter(inScope);
    const perPoli = new Map<string, ServerAppointmentRecord[]>();
    for (const a of scopedApts) perPoli.set(a.poli, [...(perPoli.get(a.poli) || []), a]);

    const cps = deps.listCheckpoints().filter((c) => c.status === 'open');
    const scopedCps = scope === 'ALL' ? cps : cps.filter((c) => {
      const apt = appointmentsStore.find((a) => a.id === c.appointment_id);
      return apt ? branchOf(apt) === scope : scope === DEFAULT_BRANCH_ID;
    });

    res.json({
      success: true,
      cabang: scope,
      tanggal: today,
      generated_at: new Date().toISOString(),
      ringkasan: {
        antrean: summarize(scopedApts),
        pasien_baru_hari_ini: patientsStore.filter((p) => {
          // created_at disimpan UTC; bandingkan dalam tanggal WIB agar pasien yang daftar 00.00–07.00 WIB tetap terhitung
          const ms = Date.parse(String(p.created_at || ''));
          return Number.isFinite(ms) && todayJakarta(ms) === today;
        }).length,
        checkpoint_terbuka: scopedCps.length,
        checkpoint_darurat: scopedCps.filter((c) => c.urgency === 'darurat').length,
        eskalasi_pemulihan: scopedCps.filter((c) => c.type === 'post_visit_report').length,
      },
      per_cabang: scope === 'ALL' ? perBranch : perBranch.filter((b) => b.id === scope),
      per_poli: Array.from(perPoli.entries())
        .map(([poli, list]) => ({ poli, ...summarize(list) }))
        .sort((a, b) => b.total - a.total),
      catatan: 'Angka dihitung langsung dari data antrean, check-in, bed, dan checkpoint di sistem. Data lama tanpa cabang dihitung ke cabang utama.',
    });
  });
}

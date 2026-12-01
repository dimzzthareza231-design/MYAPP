/**
 * Post-Visit Care & Recovery Agent (sisi pasien).
 *
 * - Panduan pulang: menerjemahkan ringkasan perawatan & aturan obat yang SUDAH terlihat pasien
 *   ke bahasa awam. Tidak menambah obat, dosis, atau diagnosis baru.
 * - Laporan kondisi: merangkum laporan pasien; keputusan "perlu perhatian tim klinik" diambil
 *   dari aturan tetap (bukan AI) agar tidak bergantung pada Gemini.
 * Tidak menggantikan evaluasi langsung dokter/perawat saat kondisi darurat atau memburuk.
 */
import { executeResilientGemini, parseSafeJson } from './aiIntelligenceEngine';
import { detectRedFlags, RED_FLAG_MESSAGE, type RedFlag } from './intakeAgent';

export const TANDA_WASPADA_UMUM = [
  'Sesak napas, nyeri dada, atau pingsan',
  'Demam tinggi yang tidak turun lebih dari 3 hari',
  'Ruam, bengkak di bibir/wajah, atau gatal hebat setelah minum obat',
  'Muntah terus-menerus atau tidak bisa makan/minum',
  'Keluhan makin berat dibanding saat kunjungan',
];

export interface CareGuide {
  ringkasan: string;
  aturan_obat: Array<{ obat: string; cara: string }>;
  tanda_waspada: string[];
  kontrol: string;
  ai_generated: boolean;
  model: string | null;
}

export interface CareSource {
  diagnosis?: string;
  instruksi?: string;
  kontrol?: string;
  obat: Array<{ name: string; dose?: string; frequency?: string }>;
}

const str = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);

export function templateGuide(src: CareSource): CareGuide {
  return {
    ringkasan: [src.diagnosis ? `Hasil kunjungan: ${src.diagnosis}.` : '', src.instruksi ? `Anjuran dokter: ${src.instruksi}.` : '']
      .filter(Boolean)
      .join(' ') || 'Ikuti anjuran dokter yang diberikan saat kunjungan.',
    aturan_obat: src.obat.map((o) => ({ obat: o.name, cara: [o.dose, o.frequency].filter(Boolean).join(', ') || 'Sesuai petunjuk di etiket obat' })),
    tanda_waspada: TANDA_WASPADA_UMUM,
    kontrol: src.kontrol || 'Sesuai anjuran dokter',
    ai_generated: false,
    model: null,
  };
}

export async function generateGuide(src: CareSource, useAi: boolean): Promise<CareGuide> {
  const base = templateGuide(src);
  if (!useAi || (!src.obat.length && !src.diagnosis && !src.instruksi)) return base;
  const prompt = [
    'Terjemahkan informasi perawatan berikut ke bahasa Indonesia sederhana untuk pasien awam.',
    'JANGAN menambah obat, dosis, diagnosis, atau saran medis baru. Jika informasi tidak ada, jangan diisi.',
    `Diagnosis/hasil kunjungan: ${str(src.diagnosis) || '-'}`,
    `Anjuran dokter: ${str(src.instruksi, 600) || '-'}`,
    `Jadwal kontrol: ${str(src.kontrol) || '-'}`,
    'Obat:',
    ...src.obat.map((o) => `- ${str(o.name, 120)} | ${str(o.dose, 80)} | ${str(o.frequency, 80)}`),
    'Format JSON: {"ringkasan": "2-3 kalimat", "aturan_obat": [{"obat": "nama persis seperti di atas", "cara": "cara minum dalam bahasa awam"}], "kontrol": ""}',
  ].join('\n');
  try {
    const out = await executeResilientGemini({
      prompt,
      systemInstruction: 'Anda membantu klinik MYITARU menjelaskan panduan pulang ke pasien. Hanya menyederhanakan bahasa, tidak memberi saran medis baru. Jawab JSON.',
    });
    const p = parseSafeJson<any>(out?.text);
    if (out && p && str(p.ringkasan)) {
      const known = new Set(src.obat.map((o) => o.name.toLowerCase()));
      const aturan = (Array.isArray(p.aturan_obat) ? p.aturan_obat : [])
        .map((x: any) => ({ obat: str(x?.obat, 120), cara: str(x?.cara, 240) }))
        // obat yang tidak ada di resep dibuang (AI tidak boleh menambah obat)
        .filter((x: { obat: string; cara: string }) => x.obat && known.has(x.obat.toLowerCase()) && x.cara);
      return {
        ringkasan: str(p.ringkasan, 600),
        aturan_obat: aturan.length === src.obat.length ? aturan : base.aturan_obat,
        tanda_waspada: TANDA_WASPADA_UMUM,
        kontrol: str(p.kontrol) || base.kontrol,
        ai_generated: true,
        model: out.modelUsed,
      };
    }
  } catch {
    // pakai template
  }
  return base;
}

export const EFEK_SAMPING_BERAT = ['ruam', 'gatal hebat', 'bengkak', 'sesak', 'muntah terus', 'perdarahan', 'pingsan', 'kulit melepuh', 'kuning'];

export interface ReportInput {
  kondisi: 'membaik' | 'sama' | 'memburuk';
  skala: number; // 0–10, berat keluhan
  efek_samping: string[];
  catatan: string;
}

export interface ReportAssessment {
  red_flags: RedFlag[];
  perlu_perhatian: boolean;
  alasan: string[];
  urgensi: 'normal' | 'tinggi' | 'darurat';
  pesan_pasien: string;
}

/** Aturan tetap: kapan laporan pasien perlu dilihat tim klinik. */
export function assessReport(r: ReportInput): ReportAssessment {
  const red_flags = detectRedFlags(r.catatan, ...r.efek_samping);
  const alasan: string[] = [];
  if (red_flags.length) alasan.push(`Tanda bahaya: ${red_flags.map((x) => x.label).join(', ')}`);
  if (r.kondisi === 'memburuk') alasan.push('Pasien melaporkan kondisi memburuk');
  if (r.skala >= 7) alasan.push(`Skala keluhan tinggi (${r.skala}/10)`);
  const berat = r.efek_samping.filter((e) => EFEK_SAMPING_BERAT.some((k) => e.toLowerCase().includes(k)));
  if (berat.length) alasan.push(`Efek samping perlu dicek: ${berat.join(', ')}`);
  const urgensi = red_flags.length ? 'darurat' : alasan.length ? 'tinggi' : 'normal';
  return {
    red_flags,
    perlu_perhatian: alasan.length > 0,
    alasan,
    urgensi,
    pesan_pasien: red_flags.length
      ? RED_FLAG_MESSAGE
      : alasan.length
        ? 'Laporan Anda akan diteruskan ke tim klinik untuk ditinjau. Bila keluhan memberat sebelum dihubungi, segera ke IGD.'
        : 'Terima kasih. Kondisi Anda tercatat stabil. Lanjutkan obat sesuai anjuran dan laporkan lagi bila ada perubahan.',
  };
}

/** Ringkasan laporan untuk tim klinik (AI bila disetujui, selain itu template). */
export async function summarizeReport(r: ReportInput, ctx: { poli: string }, useAi: boolean): Promise<{ ringkasan: string; ai_generated: boolean; model: string | null }> {
  const template = `Kondisi ${r.kondisi}, skala keluhan ${r.skala}/10${r.efek_samping.length ? `, efek samping: ${r.efek_samping.join(', ')}` : ''}${r.catatan ? `. Catatan pasien: ${str(r.catatan, 300)}` : ''}.`;
  if (!useAi || !r.catatan.trim()) return { ringkasan: template, ai_generated: false, model: null };
  try {
    const out = await executeResilientGemini({
      prompt: [
        `Laporan pemulihan pasien setelah kunjungan ${str(ctx.poli, 80)}:`,
        `Kondisi: ${r.kondisi}; skala keluhan ${r.skala}/10; efek samping: ${r.efek_samping.join(', ') || '-'}.`,
        `Catatan pasien: """${str(r.catatan, 800)}"""`,
        'Ringkas dalam 1-2 kalimat objektif untuk perawat/dokter, tanpa diagnosis atau saran terapi. Format JSON: {"ringkasan": ""}',
      ].join('\n'),
      systemInstruction: 'Anda merangkum laporan pasien untuk tenaga kesehatan. Jangan menambah informasi. Jawab JSON.',
    });
    const p = parseSafeJson<any>(out?.text);
    if (out && str(p?.ringkasan)) return { ringkasan: str(p.ringkasan, 500), ai_generated: true, model: out.modelUsed };
  } catch {
    // template
  }
  return { ringkasan: template, ai_generated: false, model: null };
}

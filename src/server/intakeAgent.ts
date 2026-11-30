/**
 * Patient Intake & Triage Agent (sisi pasien).
 *
 * Batasan: tidak menetapkan diagnosis dan tidak menjanjikan penanganan. Agen hanya
 * mengorganisasi keluhan pasien menjadi pre-visit brief untuk tenaga kesehatan.
 * Tanda bahaya dideteksi dengan aturan tetap (tanpa AI) agar tidak bergantung pada Gemini.
 * Jika Gemini tidak tersedia atau pasien tidak memberi persetujuan, dipakai pertanyaan & ringkasan baku.
 */
import { executeResilientGemini, parseSafeJson } from './aiIntelligenceEngine';

export interface RedFlag {
  kode: string;
  label: string;
}

const RED_FLAG_RULES: Array<{ kode: string; label: string; re: RegExp }> = [
  { kode: 'NYERI_DADA', label: 'Nyeri / rasa berat di dada', re: /nyeri dada|sakit dada|dada (terasa )?(berat|tertekan|sesak|nyeri)|dada kiri (sakit|nyeri)/i },
  { kode: 'SESAK', label: 'Sesak napas berat', re: /sesak( napas| nafas)? (berat|hebat|parah)|sulit (ber)?napas|sulit (ber)?nafas|tidak bisa (ber)?na[fp]as|napas tersengal|nafas tersengal/i },
  { kode: 'KESADARAN', label: 'Pingsan / penurunan kesadaran', re: /pingsan|tidak sadar|hilang kesadaran|tak sadarkan diri/i },
  { kode: 'KEJANG', label: 'Kejang', re: /kejang/i },
  { kode: 'STROKE', label: 'Kemungkinan tanda stroke', re: /wajah (mencong|miring)|bicara pelo|pelo|lemah (separuh|sebelah)|lumpuh (sebelah|separuh)|mati rasa (sebelah|separuh)/i },
  { kode: 'PERDARAHAN', label: 'Perdarahan hebat', re: /muntah darah|bab (hitam|darah)|berak (hitam|darah)|perdarahan (hebat|banyak)|pendarahan (hebat|banyak)|batuk darah/i },
  { kode: 'SIANOSIS', label: 'Bibir / kulit kebiruan', re: /bibir (biru|kebiruan)|kebiruan/i },
  { kode: 'BUNUH_DIRI', label: 'Pikiran menyakiti diri', re: /bunuh diri|mengakhiri hidup|menyakiti diri|ingin mati/i },
  { kode: 'ANAFILAKSIS', label: 'Reaksi alergi berat', re: /bengkak (di )?(bibir|lidah|wajah|tenggorokan)|alergi (berat|parah)|sesak setelah (makan|minum obat|disuntik)/i },
  { kode: 'DEMAM_BAYI', label: 'Demam pada bayi', re: /bayi .*demam|demam .*bayi/i },
  { kode: 'KEHAMILAN', label: 'Kegawatan kehamilan', re: /ketuban pecah|hamil .*(perdarahan|pendarahan|flek banyak)|(perdarahan|pendarahan) .*hamil/i },
];

export const RED_FLAG_MESSAGE =
  'Keluhan Anda mungkin membutuhkan pertolongan segera. Jangan menunggu jadwal poli: segera ke IGD terdekat atau hubungi 119 / 112.';

export function detectRedFlags(...texts: Array<string | undefined | null>): RedFlag[] {
  const joined = texts.filter(Boolean).join('\n');
  return RED_FLAG_RULES.filter((r) => r.re.test(joined)).map(({ kode, label }) => ({ kode, label }));
}

export const DEFAULT_QUESTIONS = [
  'Sejak kapan keluhan ini dirasakan?',
  'Apakah keluhan makin berat, tetap, atau membaik?',
  'Adakah keluhan lain yang menyertai (demam, mual, pusing, dll.)?',
  'Obat apa saja yang sudah atau sedang Anda minum untuk keluhan ini?',
  'Adakah alergi obat atau makanan yang Anda ketahui?',
];

export interface PreVisitBrief {
  keluhan_utama: string;
  durasi: string;
  gejala_penyerta: string[];
  obat_dikonsumsi: string[];
  alergi_dilaporkan: string;
  riwayat_relevan: string;
  pertanyaan_pasien: string;
  ringkasan_pasien: string;
}

export interface AgentMeta {
  generated: boolean; // true = dibuat Gemini
  model: string | null;
  generated_at: string;
}

const SYSTEM_INSTRUCTION = [
  'Anda adalah asisten pendaftaran pra-kunjungan klinik MYITARU di Indonesia.',
  'Tugas Anda HANYA mengorganisasi informasi keluhan pasien untuk tenaga kesehatan.',
  'Jangan pernah menyebut diagnosis, kemungkinan penyakit, saran obat, atau janji penanganan.',
  'Gunakan bahasa Indonesia yang sopan dan mudah dipahami. Jawab hanya dalam JSON sesuai format yang diminta.',
].join(' ');

const str = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);
const list = (v: unknown, max = 8) =>
  (Array.isArray(v) ? v : String(v ?? '').split(/[,;\n]/))
    .map((x) => str(x, 120))
    .filter(Boolean)
    .slice(0, max);

/** Pertanyaan lanjutan adaptif (3–5). Fallback ke pertanyaan baku. */
export async function generateFollowUpQuestions(
  keluhan: string,
  ctx: { poli: string; usia?: string; jenis_kelamin?: string },
  useAi: boolean,
): Promise<{ questions: string[]; meta: AgentMeta }> {
  const meta: AgentMeta = { generated: false, model: null, generated_at: new Date().toISOString() };
  if (!useAi) return { questions: DEFAULT_QUESTIONS, meta };
  const prompt = [
    `Poli tujuan: ${ctx.poli}. ${ctx.jenis_kelamin ? `Jenis kelamin: ${ctx.jenis_kelamin}.` : ''} ${ctx.usia ? `Usia: ${ctx.usia}.` : ''}`,
    `Keluhan pasien: """${str(keluhan, 800)}"""`,
    'Buat 3 sampai 5 pertanyaan lanjutan singkat untuk melengkapi informasi bagi tenaga kesehatan',
    '(durasi, tingkat keparahan, gejala penyerta, obat yang sudah diminum, alergi). Satu pertanyaan per butir, tanpa istilah medis rumit.',
    'Format: {"questions": ["...", "..."]}',
  ].join('\n');
  try {
    const out = await executeResilientGemini({ prompt, systemInstruction: SYSTEM_INSTRUCTION, responseSchema: undefined });
    const parsed = parseSafeJson<{ questions?: unknown }>(out?.text);
    const questions = list(parsed?.questions, 5).filter((q) => q.length > 5);
    if (out && questions.length >= 3) return { questions, meta: { generated: true, model: out.modelUsed, generated_at: meta.generated_at } };
  } catch {
    // jatuh ke pertanyaan baku
  }
  return { questions: DEFAULT_QUESTIONS, meta };
}

/** Ringkasan baku tanpa AI dari jawaban pasien. */
export function templateBrief(keluhan: string, qa: Array<{ q: string; a: string }>, obat: string, catatan: string): PreVisitBrief {
  const find = (re: RegExp) => qa.find((x) => re.test(x.q))?.a || '';
  return {
    keluhan_utama: str(keluhan, 300),
    durasi: str(find(/sejak|kapan|berapa lama/i), 120),
    gejala_penyerta: list(find(/lain|menyertai|penyerta/i)),
    obat_dikonsumsi: list([obat, find(/obat/i)].filter(Boolean).join(', ')),
    alergi_dilaporkan: str(find(/alergi/i), 200),
    riwayat_relevan: str(catatan, 300),
    pertanyaan_pasien: '',
    ringkasan_pasien: `Keluhan: ${str(keluhan, 200)}${
      find(/sejak|kapan/i) && !str(keluhan, 200).toLowerCase().includes(find(/sejak|kapan/i).toLowerCase()) ? `, sejak ${find(/sejak|kapan/i)}` : ''
    }.`,
  };
}

/** Draf pre-visit brief dari jawaban pasien. Fallback ke ringkasan baku. */
export async function generateBrief(
  keluhan: string,
  qa: Array<{ q: string; a: string }>,
  obat: string,
  catatan: string,
  useAi: boolean,
): Promise<{ brief: PreVisitBrief; meta: AgentMeta }> {
  const fallback = templateBrief(keluhan, qa, obat, catatan);
  const meta: AgentMeta = { generated: false, model: null, generated_at: new Date().toISOString() };
  if (!useAi) return { brief: fallback, meta };
  const prompt = [
    `Keluhan awal: """${str(keluhan, 800)}"""`,
    'Tanya-jawab:',
    ...qa.map((x, i) => `${i + 1}. T: ${str(x.q, 200)}\n   J: ${str(x.a, 400)}`),
    obat ? `Obat yang dibawa/diminum pasien: ${str(obat, 300)}` : '',
    catatan ? `Catatan tambahan pasien: ${str(catatan, 400)}` : '',
    'Susun pre-visit brief untuk tenaga kesehatan TANPA diagnosis. Isi hanya dari informasi pasien; tulis "-" bila tidak disebut.',
    'Format JSON: {"keluhan_utama": "", "durasi": "", "gejala_penyerta": [], "obat_dikonsumsi": [], "alergi_dilaporkan": "",',
    '"riwayat_relevan": "", "pertanyaan_pasien": "pertanyaan yang ingin pasien sampaikan ke dokter, jika ada",',
    '"ringkasan_pasien": "1-2 kalimat bahasa awam untuk dikonfirmasi pasien"}',
  ]
    .filter(Boolean)
    .join('\n');
  try {
    const out = await executeResilientGemini({ prompt, systemInstruction: SYSTEM_INSTRUCTION });
    const p = parseSafeJson<Record<string, unknown>>(out?.text);
    if (out && p && str(p.keluhan_utama)) {
      return {
        brief: {
          keluhan_utama: str(p.keluhan_utama),
          durasi: str(p.durasi, 120),
          gejala_penyerta: list(p.gejala_penyerta),
          obat_dikonsumsi: list(p.obat_dikonsumsi),
          alergi_dilaporkan: str(p.alergi_dilaporkan, 200),
          riwayat_relevan: str(p.riwayat_relevan),
          pertanyaan_pasien: str(p.pertanyaan_pasien),
          ringkasan_pasien: str(p.ringkasan_pasien, 400) || fallback.ringkasan_pasien,
        },
        meta: { generated: true, model: out.modelUsed, generated_at: meta.generated_at },
      };
    }
  } catch {
    // jatuh ke ringkasan baku
  }
  return { brief: fallback, meta };
}

/** Terapkan koreksi pasien (Checkpoint Pasien 1) hanya pada kolom brief yang dikenal. */
export function applyBriefEdits(brief: PreVisitBrief, edits: unknown): PreVisitBrief {
  if (!edits || typeof edits !== 'object') return brief;
  const e = edits as Record<string, unknown>;
  const next = { ...brief };
  for (const k of ['keluhan_utama', 'durasi', 'alergi_dilaporkan', 'riwayat_relevan', 'pertanyaan_pasien', 'ringkasan_pasien'] as const) {
    if (e[k] !== undefined) next[k] = str(e[k], k === 'ringkasan_pasien' ? 400 : 300);
  }
  if (e.gejala_penyerta !== undefined) next.gejala_penyerta = list(e.gejala_penyerta);
  if (e.obat_dikonsumsi !== undefined) next.obat_dikonsumsi = list(e.obat_dikonsumsi);
  return next;
}

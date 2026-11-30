/**
 * Clinical Safety Checker berbasis aturan tetap (tanpa AI) untuk resep rawat jalan:
 * alergi & reaksi silang, interaksi obat penting, duplikasi terapi, dan dosis harian maksimum.
 * Hasilnya peringatan untuk dokter (Checkpoint Inti 1), bukan keputusan otomatis.
 * Daftar ini sengaja ringkas dan konservatif; bukan pengganti referensi farmakologi lengkap.
 */

export type AlertLevel = 'kontraindikasi' | 'mayor' | 'moderat' | 'info';

export interface SafetyAlert {
  id: string;
  level: AlertLevel;
  kategori: 'alergi' | 'interaksi' | 'duplikasi' | 'dosis';
  pesan: string;
  obat: string[];
}

export interface RxItem {
  name: string;
  qty?: string;
  rules?: string;
}

/** Kelas obat → kata kunci nama generik/dagang (huruf kecil). */
const CLASSES: Record<string, { label: string; keys: string[] }> = {
  penicillin: { label: 'Penisilin', keys: ['amoxicillin', 'amoksisilin', 'ampicillin', 'ampisilin', 'penicillin', 'penisilin', 'co-amoxiclav', 'augmentin', 'amoxiclav'] },
  cephalosporin: { label: 'Sefalosporin', keys: ['cefadroxil', 'sefadroksil', 'cefixime', 'sefiksim', 'ceftriaxone', 'seftriakson', 'cefotaxime', 'cefalexin', 'sefaleksin', 'cefuroxime'] },
  nsaid: { label: 'OAINS', keys: ['ibuprofen', 'asam mefenamat', 'mefenamic', 'diclofenac', 'diklofenak', 'ketorolac', 'ketorolak', 'meloxicam', 'meloksikam', 'naproxen', 'naproksen', 'piroxicam', 'piroksikam', 'ketoprofen', 'celecoxib'] },
  aspirin: { label: 'Aspirin', keys: ['aspirin', 'asetosal', 'acetylsalicylic', 'aspilet'] },
  sulfa: { label: 'Sulfonamida', keys: ['cotrimoxazole', 'kotrimoksazol', 'sulfamethoxazole', 'sulfametoksazol', 'bactrim'] },
  quinolone: { label: 'Kuinolon', keys: ['ciprofloxacin', 'siprofloksasin', 'levofloxacin', 'levofloksasin', 'ofloxacin', 'moxifloxacin'] },
  macrolide_strong: { label: 'Makrolida (penghambat CYP3A4)', keys: ['clarithromycin', 'klaritromisin', 'erythromycin', 'eritromisin'] },
  statin_cyp3a4: { label: 'Statin (simvastatin/atorvastatin)', keys: ['simvastatin', 'atorvastatin', 'lovastatin'] },
  warfarin: { label: 'Warfarin', keys: ['warfarin', 'simarc'] },
  clopidogrel: { label: 'Klopidogrel', keys: ['clopidogrel', 'klopidogrel', 'plavix'] },
  acei: { label: 'ACE inhibitor', keys: ['captopril', 'kaptopril', 'lisinopril', 'ramipril', 'enalapril', 'perindopril', 'imidapril'] },
  arb: { label: 'ARB', keys: ['candesartan', 'kandesartan', 'valsartan', 'losartan', 'irbesartan', 'telmisartan', 'olmesartan'] },
  k_sparing: { label: 'Diuretik hemat kalium', keys: ['spironolactone', 'spironolakton', 'eplerenone', 'amiloride'] },
  nitrate: { label: 'Nitrat', keys: ['isosorbide', 'isosorbid', 'isdn', 'nitroglycerin', 'nitrogliserin', 'gliseril trinitrat'] },
  pde5: { label: 'PDE5 inhibitor', keys: ['sildenafil', 'tadalafil', 'vardenafil'] },
  ppi_omeprazole: { label: 'Omeprazol/esomeprazol', keys: ['omeprazole', 'omeprazol', 'esomeprazole', 'esomeprazol'] },
  opioid: { label: 'Opioid', keys: ['tramadol', 'codeine', 'kodein', 'morphine', 'morfin', 'fentanyl'] },
  benzo: { label: 'Benzodiazepin', keys: ['diazepam', 'alprazolam', 'clobazam', 'klobazam', 'lorazepam', 'midazolam'] },
  theophylline: { label: 'Teofilin', keys: ['theophylline', 'teofilin', 'aminophylline', 'aminofilin'] },
  paracetamol: { label: 'Parasetamol', keys: ['paracetamol', 'parasetamol', 'acetaminophen', 'panadol', 'sanmol'] },
};

/** Interaksi penting antar kelas. */
const INTERACTIONS: Array<{ a: string; b: string; level: AlertLevel; pesan: string }> = [
  { a: 'pde5', b: 'nitrate', level: 'kontraindikasi', pesan: 'Risiko hipotensi berat yang mengancam jiwa.' },
  { a: 'warfarin', b: 'nsaid', level: 'mayor', pesan: 'Risiko perdarahan meningkat.' },
  { a: 'warfarin', b: 'aspirin', level: 'mayor', pesan: 'Risiko perdarahan meningkat.' },
  { a: 'warfarin', b: 'clopidogrel', level: 'mayor', pesan: 'Risiko perdarahan meningkat.' },
  { a: 'acei', b: 'k_sparing', level: 'mayor', pesan: 'Risiko hiperkalemia.' },
  { a: 'arb', b: 'k_sparing', level: 'mayor', pesan: 'Risiko hiperkalemia.' },
  { a: 'acei', b: 'arb', level: 'mayor', pesan: 'Blokade ganda RAAS: risiko hiperkalemia & gangguan ginjal.' },
  { a: 'statin_cyp3a4', b: 'macrolide_strong', level: 'mayor', pesan: 'Kadar statin naik: risiko miopati/rabdomiolisis.' },
  { a: 'quinolone', b: 'theophylline', level: 'mayor', pesan: 'Kadar teofilin naik: risiko toksisitas/kejang.' },
  { a: 'opioid', b: 'benzo', level: 'mayor', pesan: 'Risiko depresi napas & sedasi berat.' },
  { a: 'nsaid', b: 'aspirin', level: 'moderat', pesan: 'Risiko perdarahan saluran cerna; OAINS dapat mengurangi efek antiplatelet aspirin.' },
  { a: 'clopidogrel', b: 'ppi_omeprazole', level: 'moderat', pesan: 'Omeprazol dapat menurunkan efek klopidogrel; pertimbangkan pantoprazol.' },
  { a: 'nsaid', b: 'acei', level: 'moderat', pesan: 'Risiko gangguan fungsi ginjal & berkurangnya efek antihipertensi.' },
  { a: 'nsaid', b: 'arb', level: 'moderat', pesan: 'Risiko gangguan fungsi ginjal & berkurangnya efek antihipertensi.' },
];

/** Dosis harian maksimum dewasa (mg) dan anak (mg/kg/hari). */
const MAX_DAILY: Record<string, { label: string; adultMg: number; pediatricMgPerKg?: number }> = {
  paracetamol: { label: 'Parasetamol', adultMg: 4000, pediatricMgPerKg: 75 },
  ibuprofen: { label: 'Ibuprofen', adultMg: 3200, pediatricMgPerKg: 40 },
  'asam mefenamat': { label: 'Asam mefenamat', adultMg: 1500 },
  diclofenac: { label: 'Diklofenak', adultMg: 150 },
  tramadol: { label: 'Tramadol', adultMg: 400 },
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export function classesOf(drugName: string): string[] {
  const n = norm(drugName);
  return Object.entries(CLASSES)
    .filter(([, c]) => c.keys.some((k) => n.includes(k)))
    .map(([id]) => id);
}

/** mg per satuan dari nama obat (mis. "Paracetamol 500mg", "Amoxicillin 0,5 g"). */
export function strengthMg(text: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*(mg|g)\b/i.exec(text);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  return m[2].toLowerCase() === 'g' ? v * 1000 : v;
}

/** Frekuensi × jumlah per minum dari aturan pakai (mis. "3 x 1 tablet", "3x2"). */
export function unitsPerDay(rules: string): number | null {
  const m = /(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?|½|setengah)/i.exec(rules);
  if (!m) return null;
  const per = m[2] === '½' || /setengah/i.test(m[2]) ? 0.5 : parseFloat(m[2].replace(',', '.'));
  return parseInt(m[1], 10) * per;
}

function allergyTerms(alergi: string | string[] | undefined): string {
  const raw = Array.isArray(alergi) ? alergi.join(', ') : String(alergi || '');
  const n = norm(raw);
  // "tidak ada" / "-" berarti tidak ada alergi tercatat
  return /^(-|tidak ada|tidak ada alergi.*|tidak ada riwayat.*|none|nihil)$/.test(n) ? '' : n;
}

export function checkPrescription(input: {
  obat: RxItem[];
  alergi?: string | string[];
  berat_kg?: number | null;
  usia_tahun?: number | null;
}): SafetyAlert[] {
  const alerts: SafetyAlert[] = [];
  const add = (a: Omit<SafetyAlert, 'id'>) => {
    const id = `${a.kategori}:${a.obat.slice().sort().join('+')}:${a.pesan.slice(0, 24)}`;
    if (!alerts.some((x) => x.id === id)) alerts.push({ ...a, id });
  };
  const items = (input.obat || []).filter((o) => o && String(o.name || '').trim());
  const withClasses = items.map((o) => ({ o, cls: classesOf(o.name) }));
  const allergy = allergyTerms(input.alergi);

  // 1. Alergi & reaksi silang
  if (allergy) {
    for (const { o, cls } of withClasses) {
      const name = norm(o.name);
      const hitName = name.split(/[\s\d]+/).filter((w) => w.length > 4).some((w) => allergy.includes(w));
      const hitClass = cls.find((c) => allergy.includes(CLASSES[c].label.toLowerCase()) || CLASSES[c].keys.some((k) => allergy.includes(k)));
      if (hitName || hitClass) {
        add({ level: 'kontraindikasi', kategori: 'alergi', obat: [o.name], pesan: `Pasien tercatat alergi ${hitClass ? CLASSES[hitClass].label : 'obat ini'} (${allergy}).` });
      } else if (cls.includes('cephalosporin') && (allergy.includes('penisilin') || allergy.includes('penicillin') || CLASSES.penicillin.keys.some((k) => allergy.includes(k)))) {
        add({ level: 'moderat', kategori: 'alergi', obat: [o.name], pesan: 'Alergi penisilin tercatat: kemungkinan reaksi silang dengan sefalosporin.' });
      } else if ((cls.includes('nsaid') || cls.includes('aspirin')) && /oains|nsaid|ibuprofen|aspirin|asetosal|antinyeri/.test(allergy)) {
        add({ level: 'mayor', kategori: 'alergi', obat: [o.name], pesan: 'Alergi/intoleransi OAINS tercatat: kemungkinan reaksi silang.' });
      }
    }
  }

  // 2. Interaksi antar obat
  for (let i = 0; i < withClasses.length; i++) {
    for (let j = i + 1; j < withClasses.length; j++) {
      const A = withClasses[i];
      const B = withClasses[j];
      for (const rule of INTERACTIONS) {
        if ((A.cls.includes(rule.a) && B.cls.includes(rule.b)) || (A.cls.includes(rule.b) && B.cls.includes(rule.a))) {
          add({ level: rule.level, kategori: 'interaksi', obat: [A.o.name, B.o.name], pesan: `${CLASSES[rule.a].label} + ${CLASSES[rule.b].label}: ${rule.pesan}` });
        }
      }
      // 3. Duplikasi kelas terapi
      const dup = A.cls.find((c) => B.cls.includes(c));
      if (dup) {
        add({ level: dup === 'nsaid' || dup === 'paracetamol' ? 'mayor' : 'moderat', kategori: 'duplikasi', obat: [A.o.name, B.o.name], pesan: `Duplikasi terapi ${CLASSES[dup].label}.` });
      }
    }
  }

  // 4. Dosis harian maksimum (dihitung dari kekuatan × frekuensi bila tertulis)
  const totals = new Map<string, { mg: number; obat: string[] }>();
  for (const o of items) {
    const n = norm(o.name);
    const key = Object.keys(MAX_DAILY).find((k) => n.includes(k) || (k === 'paracetamol' && CLASSES.paracetamol.keys.some((x) => n.includes(x))));
    const mg = strengthMg(o.name);
    const units = unitsPerDay(o.rules || '');
    if (!key || mg == null || units == null) continue;
    const t = totals.get(key) || { mg: 0, obat: [] };
    t.mg += mg * units;
    t.obat.push(o.name);
    totals.set(key, t);
  }
  const weight = input.berat_kg && input.berat_kg > 0 ? input.berat_kg : null;
  const isChild = (input.usia_tahun != null && input.usia_tahun < 12) || (weight != null && weight < 40);
  for (const [key, t] of totals) {
    const lim = MAX_DAILY[key];
    if (isChild && lim.pediatricMgPerKg && weight) {
      const max = lim.pediatricMgPerKg * weight;
      if (t.mg > max) add({ level: 'mayor', kategori: 'dosis', obat: t.obat, pesan: `${lim.label} ${Math.round(t.mg)} mg/hari melebihi batas anak ${lim.pediatricMgPerKg} mg/kg/hari (${Math.round(max)} mg untuk ${weight} kg).` });
    } else if (t.mg > lim.adultMg) {
      add({ level: 'mayor', kategori: 'dosis', obat: t.obat, pesan: `${lim.label} ${Math.round(t.mg)} mg/hari melebihi dosis maksimum dewasa ${lim.adultMg} mg/hari.` });
    }
  }
  if (isChild && !weight && items.some((o) => classesOf(o.name).length)) {
    add({ level: 'info', kategori: 'dosis', obat: [], pesan: 'Pasien anak tanpa berat badan: dosis per kg tidak bisa dicek. Isi berat badan.' });
  }

  const order: AlertLevel[] = ['kontraindikasi', 'mayor', 'moderat', 'info'];
  return alerts.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
}

/** Peringatan yang wajib dikonfirmasi dokter (dengan alasan) sebelum resep disimpan. */
export const requiresAcknowledgement = (a: SafetyAlert) => a.level === 'kontraindikasi' || a.level === 'mayor';

/**
 * Utilitas QR MYITARU: kode verifikasi dokumen, URL verifikasi/RM, dan parser hasil scan.
 *
 * Kode verifikasi berformat `MYT-<JENIS>-<ID>-<CEK>`. `<CEK>` adalah checksum FNV-1a
 * (base36, 5 karakter) atas `MYT-<JENIS>-<ID>`, sehingga kode yang salah ketik/terpotong
 * langsung terdeteksi. Checksum ini bukan tanda tangan kriptografis.
 */

export const QR_DOC_TYPES = {
  LAB: 'Hasil Laboratorium',
  RAD: 'Hasil Radiologi',
  DOC: 'Dokumen Rekam Medis',
  RES: 'Resume Medis',
  KWT: 'Kwitansi Pembayaran',
  PAY: 'Tagihan Pembayaran',
  ETK: 'Etiket Obat',
} as const;

export type QrDocType = keyof typeof QR_DOC_TYPES;

const PUBLIC_ORIGIN = 'https://myitaru.my.id';
const CODE_RE = /^MYT-([A-Z]{3})-([A-Z0-9]{1,40})-([A-Z0-9]{5})$/;

function appOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin?.startsWith('http')) {
    return window.location.origin;
  }
  return PUBLIC_ORIGIN;
}

/** Normalisasi ID menjadi huruf besar & angka saja (maks 40 karakter). */
export function normalizeQrId(id: string | number): string {
  return String(id ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 40);
}

function checksum(body: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < body.length; i++) {
    h ^= body.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).toUpperCase().padStart(5, '0').slice(-5);
}

/** Buat kode verifikasi deterministik. ID kosong menghasilkan '0'. */
export function makeVerificationCode(type: QrDocType, id: string | number): string {
  const body = `MYT-${type}-${normalizeQrId(id) || '0'}`;
  return `${body}-${checksum(body)}`;
}

export interface VerificationResult {
  valid: boolean;
  code: string;
  type?: QrDocType;
  typeLabel?: string;
  id?: string;
  reason?: string;
}

/** Validasi format & checksum kode verifikasi. */
export function verifyVerificationCode(raw: string): VerificationResult {
  const code = String(raw ?? '').trim().toUpperCase();
  const m = CODE_RE.exec(code);
  if (!m) return { valid: false, code, reason: 'Format kode tidak dikenali' };
  const [, type, id, chk] = m;
  if (!(type in QR_DOC_TYPES)) return { valid: false, code, reason: 'Jenis dokumen tidak dikenali' };
  if (checksum(`MYT-${type}-${id}`) !== chk) return { valid: false, code, reason: 'Checksum tidak cocok' };
  const t = type as QrDocType;
  return { valid: true, code, type: t, typeLabel: QR_DOC_TYPES[t], id };
}

/** URL publik untuk memverifikasi dokumen (dipindai dari kertas cetak). */
export function buildVerifyUrl(code: string, origin = appOrigin()): string {
  return `${origin}/verify/${encodeURIComponent(code)}`;
}

/** Kode + URL verifikasi sekaligus, untuk dirender di dokumen cetak. */
export function documentQr(type: QrDocType, id: string | number, origin?: string) {
  const code = makeVerificationCode(type, id);
  return { code, url: buildVerifyUrl(code, origin) };
}

/** Deep link staf ke ringkasan EMR pasien berdasarkan No. RM. */
export function buildPatientRmUrl(noRm: string, origin = appOrigin()): string {
  return `${origin}/modul/rekam-medis?rm=${encodeURIComponent(noRm)}&source=qr`;
}

export type ScanResult =
  | { kind: 'rm'; value: string; checkinToken?: string }
  | { kind: 'verify'; value: string }
  | { kind: 'unknown'; value: string };

/**
 * Tafsirkan isi QR/barcode hasil scan:
 * URL verifikasi, URL/JSON/skema `MYITARU:RM:` berisi No. RM, kode verifikasi, atau teks polos.
 */
export function parseQrPayload(raw: string): ScanResult {
  const clean = String(raw ?? '').trim();
  if (!clean) return { kind: 'unknown', value: '' };

  if (CODE_RE.test(clean.toUpperCase())) return { kind: 'verify', value: clean.toUpperCase() };

  // QR check-in bertanda tangan dari aplikasi pasien: MYITARU:CHECKIN:v1:<RM>:<exp>:<sig>
  const checkin = /^MYITARU:CHECKIN:v1:([^:]+):\d+:[\w-]+$/.exec(clean);
  if (checkin) return { kind: 'rm', value: checkin[1], checkinToken: clean };

  if (/^https?:\/\//i.test(clean) || clean.startsWith('/') || clean.startsWith('?')) {
    try {
      const url = new URL(clean, PUBLIC_ORIGIN);
      const verify = /\/verify\/([^/?#]+)/.exec(url.pathname);
      if (verify) return { kind: 'verify', value: decodeURIComponent(verify[1]).toUpperCase() };
      const rm = url.searchParams.get('rm') || url.searchParams.get('no_rm');
      if (rm) return { kind: 'rm', value: rm.trim() };
      return { kind: 'unknown', value: clean };
    } catch {
      return { kind: 'unknown', value: clean };
    }
  }

  if (clean.startsWith('{')) {
    try {
      const obj = JSON.parse(clean);
      const rm = obj?.no_rm ?? obj?.noRm ?? obj?.rm;
      if (rm) return { kind: 'rm', value: String(rm).trim() };
    } catch {
      /* bukan JSON */
    }
    return { kind: 'unknown', value: clean };
  }

  const scheme = /^MYITARU:RM:(.+)$/i.exec(clean);
  if (scheme) return { kind: 'rm', value: scheme[1].trim() };

  // Barcode gun / teks polos: anggap No. RM atau NIK
  return { kind: 'rm', value: clean };
}

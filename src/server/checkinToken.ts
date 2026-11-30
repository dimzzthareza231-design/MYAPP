/**
 * Token QR check-in pasien yang ditandatangani server (HMAC-SHA256).
 *
 * Format: `MYITARU:CHECKIN:v1:<No.RM>:<exp detik unix>:<tanda tangan base64url>`
 * QR ini hanya bisa dibuat oleh server untuk pasien yang sudah login di aplikasi pasien,
 * sehingga staf yang memindainya di aplikasi inti tahu identitas pasien sudah tervalidasi.
 * Secret dibaca dari `CHECKIN_QR_SECRET` (wrangler secret).
 */
import { createHmac, timingSafeEqual } from 'crypto';

export const CHECKIN_PREFIX = 'MYITARU:CHECKIN:v1:';
export const CHECKIN_TTL_SECONDS = 12 * 3600;
const DEV_SECRET = 'myitaru-dev-checkin-secret';

export function checkinSecret(): { secret: string; configured: boolean } {
  const s = process.env.CHECKIN_QR_SECRET || '';
  return s.length >= 16 ? { secret: s, configured: true } : { secret: DEV_SECRET, configured: false };
}

function sign(rm: string, exp: number, secret: string): string {
  return createHmac('sha256', secret).update(`${rm}|${exp}`).digest('base64url').slice(0, 32);
}

export function createCheckinToken(no_rm: string, nowMs = Date.now()): { token: string; expiresAt: string } {
  const exp = Math.floor(nowMs / 1000) + CHECKIN_TTL_SECONDS;
  const token = `${CHECKIN_PREFIX}${no_rm}:${exp}:${sign(no_rm, exp, checkinSecret().secret)}`;
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export type CheckinTokenResult =
  | { valid: true; no_rm: string; expiresAt: string }
  | { valid: false; reason: 'format' | 'signature' | 'expired'; message: string };

export function verifyCheckinToken(raw: unknown, nowMs = Date.now()): CheckinTokenResult {
  const s = String(raw ?? '').trim();
  if (!s.startsWith(CHECKIN_PREFIX)) {
    return { valid: false, reason: 'format', message: 'Bukan QR check-in MYITARU. Minta pasien membuka Kartu QR di aplikasi pasien.' };
  }
  const parts = s.slice(CHECKIN_PREFIX.length).split(':');
  if (parts.length !== 3 || !/^\d+$/.test(parts[1])) {
    return { valid: false, reason: 'format', message: 'Format QR check-in rusak.' };
  }
  const [rm, expStr, sig] = parts;
  const exp = Number(expStr);
  const expected = Buffer.from(sign(rm, exp, checkinSecret().secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { valid: false, reason: 'signature', message: 'Tanda tangan QR tidak sah. QR ini bukan buatan sistem MYITARU.' };
  }
  if (exp * 1000 < nowMs) {
    return { valid: false, reason: 'expired', message: 'QR check-in sudah kedaluwarsa. Minta pasien membuka ulang Kartu QR.' };
  }
  return { valid: true, no_rm: rm, expiresAt: new Date(exp * 1000).toISOString() };
}

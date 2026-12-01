/**
 * Verifikasi token Cloudflare Turnstile di server.
 * Secret dibaca dari `CLOUDFLARE_TURNSTILE_SECRET_KEY` (wrangler secret).
 * Tanpa secret (pengembangan lokal) verifikasi dilewati dan `enforced` bernilai false.
 */

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface TurnstileResult {
  success: boolean;
  enforced: boolean;
  errorCodes?: string[];
  hostname?: string;
  action?: string;
  challenge_ts?: string;
}

/** Secret asli (bukan secret uji Cloudflare `1x…`/`2x…`/`3x…`). */
export function turnstileSecret(): string | null {
  const s = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY || '';
  return s && !/^[123]x0{10}/.test(s) ? s : null;
}

/** Hostname frontend produksi (route Worker `myitaru-app`). Override via env `TURNSTILE_HOSTNAMES` (dipisah koma). */
const DEFAULT_HOSTNAMES = [
  'myitaru.my.id',
  'www.myitaru.my.id',
  'app.myitaru.my.id',
  'karyawan.myitaru.my.id',
  'db-publik.myitaru.my.id',
  'db-inti.myitaru.my.id',
  'db-karyawan.myitaru.my.id',
];

export function turnstileHostnames(): Set<string> {
  const raw = process.env.TURNSTILE_HOSTNAMES;
  const list = raw ? raw.split(',') : DEFAULT_HOSTNAMES;
  return new Set(list.map((h) => h.trim().toLowerCase()).filter(Boolean));
}

export async function verifyTurnstile(
  token: unknown,
  remoteIp?: string,
  expectedAction?: string,
): Promise<TurnstileResult> {
  const secret = turnstileSecret();
  if (!secret) return { success: true, enforced: false };
  if (typeof token !== 'string' || !token || token.length > 2048) {
    return { success: false, enforced: true, errorCodes: ['missing-input-response'] };
  }
  const hostnames = turnstileHostnames();
  if (hostnames.size === 0) return { success: false, enforced: true, errorCodes: ['hostname-not-configured'] };
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);
  try {
    const res = await fetch(SITEVERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`siteverify ${res.status}`);
    const data: any = await res.json();
    const actionOk = !expectedAction || data?.action === expectedAction;
    const hostOk = typeof data?.hostname === 'string' && hostnames.has(data.hostname.toLowerCase());
    const errorCodes: string[] = [...(data?.['error-codes'] || [])];
    if (data?.success === true && !actionOk) errorCodes.push('action-mismatch');
    if (data?.success === true && !hostOk) errorCodes.push('hostname-mismatch');
    return {
      success: data?.success === true && actionOk && hostOk,
      enforced: true,
      errorCodes,
      hostname: data?.hostname,
      action: data?.action,
      challenge_ts: data?.challenge_ts,
    };
  } catch {
    // Gagal menghubungi Cloudflare: tolak, jangan loloskan diam-diam.
    return { success: false, enforced: true, errorCodes: ['internal-error'] };
  }
}

export function clientIp(headers: Record<string, unknown>): string | undefined {
  const raw = headers['cf-connecting-ip'] || headers['x-forwarded-for'];
  return typeof raw === 'string' ? raw.split(',')[0].trim() : undefined;
}

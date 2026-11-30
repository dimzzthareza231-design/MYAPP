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

export async function verifyTurnstile(token: unknown, remoteIp?: string): Promise<TurnstileResult> {
  const secret = turnstileSecret();
  if (!secret) return { success: true, enforced: false };
  if (typeof token !== 'string' || !token) {
    return { success: false, enforced: true, errorCodes: ['missing-input-response'] };
  }
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);
  try {
    const res = await fetch(SITEVERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(8000) });
    const data: any = await res.json();
    return {
      success: data?.success === true,
      enforced: true,
      errorCodes: data?.['error-codes'],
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

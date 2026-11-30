/**
 * Token sesi staf dari server (diterbitkan /api/staff/session/*).
 * `installStaffFetch()` menambahkan header `X-Staff-Token` ke semua panggilan API aplikasi inti,
 * dan memicu event `staff-session-expired` bila server menolak sesi (401).
 */
const KEY = 'myitaru_staff_session_v1';
const STAFF_PREFIXES = ['/api/v1/', '/api/ai/', '/api/satusehat/', '/api/vclaim/', '/api/cloudflare/', '/api/staff/'];

interface Stored {
  token: string;
  expiresAt: string;
}

export function getStaffToken(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s: Stored = JSON.parse(raw);
    if (!s.token || new Date(s.expiresAt).getTime() <= Date.now()) {
      localStorage.removeItem(KEY);
      return null;
    }
    return s.token;
  } catch {
    return null;
  }
}

export function setStaffToken(token: string, expiresAt: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ token, expiresAt }));
  } catch {
    // penyimpanan diblokir: token tetap hilang saat reload
  }
}

export function clearStaffToken() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // abaikan
  }
}

function staffPath(input: RequestInfo | URL): string | null {
  try {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return STAFF_PREFIXES.some((p) => url.pathname.startsWith(p)) ? url.pathname : null;
  } catch {
    return null;
  }
}

let installed = false;

export function installStaffFetch() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = staffPath(input);
    if (!path) return original(input, init);
    const token = getStaffToken();
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (token && !headers.has('X-Staff-Token')) headers.set('X-Staff-Token', token);
    const res = await original(input, { ...init, headers });
    if (res.status === 401 && !path.startsWith('/api/staff/session')) {
      window.dispatchEvent(new CustomEvent('staff-session-expired'));
    }
    return res;
  };
}

/** Panggil endpoint sesi staf dan simpan tokennya. */
export async function startStaffSession(
  path: '/api/staff/session/password' | '/api/staff/session/firebase',
  body: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: any }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.token) setStaffToken(data.token, data.expires_at);
    return { ok: res.ok && !!data?.token, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { message: 'Tidak bisa terhubung ke server.' } };
  }
}

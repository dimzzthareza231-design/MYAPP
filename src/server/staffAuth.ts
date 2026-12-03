/**
 * Autentikasi & otorisasi staf aplikasi inti di server.
 *
 * - Login akun lokal (username + kata sandi, hash PBKDF2-SHA256) atau Firebase (Google / email),
 *   lalu server menerbitkan token sesi staf bertanda tangan HMAC (berlaku 12 jam).
 * - Semua API aplikasi inti (/api/v1, /api/ai, /api/satusehat, /api/vclaim, /api/cloudflare)
 *   wajib membawa token itu di header `X-Staff-Token`; permintaan yang mengubah data dicatat ke audit.
 * - Secret: `STAFF_SESSION_SECRET` (wrangler secret).
 */
import { createHmac, timingSafeEqual } from 'crypto';
import type express from 'express';
import { persistMap } from './persistence';
import { STAFF_SEED } from './staffSeed';
import { effectiveModules, getRoleById } from '../data/roles';
import { checkApiPermission, permissionOverrides, resetRoleModules, setRoleModules } from './rolePermissions';

export interface StaffSeed {
  id: string;
  username: string;
  nama: string;
  roleId: string;
  email: string;
  passwordHash: string;
}

export interface StaffAccount extends StaffSeed {
  aktif: boolean;
  dibuatPada: string;
  mustChangePassword?: boolean;
}

export interface StaffIdentity {
  id: string;
  username: string;
  nama: string;
  roleId: string;
  email: string;
  provider: 'password' | 'firebase';
}

declare module 'express-serve-static-core' {
  interface Request {
    staff?: StaffIdentity;
  }
}

const SESSION_TTL_SECONDS = 12 * 3600;
const PBKDF2_ITERATIONS = 100_000; // batas maksimum Web Crypto di Cloudflare Workers
const DEV_SECRET = 'myitaru-dev-staff-session-secret';
const ADMIN_ROLES = ['super_admin', 'admin'];

/** Prefix API yang hanya untuk staf. */
export const STAFF_API_PREFIXES = ['/api/v1/', '/api/ai/', '/api/satusehat/', '/api/vclaim/', '/api/cloudflare/'];
/** Endpoint staf yang tetap publik (pemantauan). */
const PUBLIC_STAFF_PATHS = new Set(['/api/v1/health']);

// --- Direktori akun ---------------------------------------------------------------------

type Override = StaffAccount | { id: string; deleted: true };
const overrides = new Map<string, Override>();
let persisted = false;

function ensurePersisted() {
  if (persisted) return;
  persistMap('inti.staffAccounts', 'inti', overrides);
  persisted = true;
}

export function listStaffAccounts(): StaffAccount[] {
  const byId = new Map<string, StaffAccount>();
  for (const s of STAFF_SEED) byId.set(s.id, { ...s, aktif: true, dibuatPada: '2026-01-01' });
  for (const o of overrides.values()) {
    if ('deleted' in o) byId.delete(o.id);
    else byId.set(o.id, o);
  }
  return Array.from(byId.values());
}

const findByLogin = (identifier: string) => {
  const id = identifier.trim().toLowerCase();
  return listStaffAccounts().find((a) => a.username.toLowerCase() === id || a.email.toLowerCase() === id);
};

export const publicAccount = ({ passwordHash: _h, ...rest }: StaffAccount) => rest;

// --- Kata sandi (PBKDF2 lewat Web Crypto, jalan di Node & Workers) ----------------------

const b64u = (u: Uint8Array) => Buffer.from(u).toString('base64url');

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64u(salt)}$${b64u(await pbkdf2(password, salt, PBKDF2_ITERATIONS))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, iter, saltB64, hashB64] = String(stored || '').split('$');
  if (alg !== 'pbkdf2' || !iter || !saltB64 || !hashB64) return false;
  const actual = await pbkdf2(password, new Uint8Array(Buffer.from(saltB64, 'base64url')), Number(iter));
  const expected = Buffer.from(hashB64, 'base64url');
  return expected.length === actual.length && timingSafeEqual(expected, Buffer.from(actual));
}

// --- Token sesi -------------------------------------------------------------------------

export function staffSecret(): { secret: string; configured: boolean } {
  const s = process.env.STAFF_SESSION_SECRET || '';
  return s.length >= 16 ? { secret: s, configured: true } : { secret: DEV_SECRET, configured: false };
}

const hmac = (data: string) => createHmac('sha256', staffSecret().secret).update(data).digest('base64url');

export function issueStaffToken(who: StaffIdentity, nowMs = Date.now()): { token: string; expiresAt: string } {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const body = Buffer.from(JSON.stringify({ ...who, exp })).toString('base64url');
  return { token: `stf.${body}.${hmac(body)}`, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyStaffToken(raw: unknown, nowMs = Date.now()): StaffIdentity | null {
  const parts = String(raw ?? '').split('.');
  if (parts.length !== 3 || parts[0] !== 'stf') return null;
  const expected = Buffer.from(hmac(parts[1]));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (typeof p.exp !== 'number' || p.exp * 1000 < nowMs) return null;
    // Akun yang dinonaktifkan / dihapus kehilangan akses walau token belum kedaluwarsa
    if (p.provider === 'password') {
      const acc = listStaffAccounts().find((a) => a.id === p.id);
      if (!acc || !acc.aktif) return null;
      return { id: acc.id, username: acc.username, nama: acc.nama, roleId: acc.roleId, email: acc.email, provider: 'password' };
    }
    return { id: p.id, username: p.username, nama: p.nama, roleId: p.roleId, email: p.email, provider: p.provider };
  } catch {
    return null;
  }
}

// --- Firebase ID token ------------------------------------------------------------------

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'collective-district-db34d';
const FIRESTORE_DB_ID = process.env.FIRESTORE_DATABASE_ID || 'ai-studio-myitaru-13376d89-b09a-4198-9b0d-d306a2d512e0';
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwksCache: { keys: Record<string, JsonWebKey>; until: number } | null = null;

async function firebaseKeys(): Promise<Record<string, JsonWebKey>> {
  if (jwksCache && jwksCache.until > Date.now()) return jwksCache.keys;
  const res = await fetch(JWKS_URL, { signal: AbortSignal.timeout(8000) });
  const data: any = await res.json();
  const keys = Object.fromEntries((data.keys || []).map((k: any) => [k.kid, k]));
  jwksCache = { keys, until: Date.now() + 3600_000 };
  return keys;
}

/** Verifikasi tanda tangan & klaim Firebase ID token. Mengembalikan payload atau null. */
export async function verifyFirebaseIdToken(idToken: string, nowMs = Date.now()): Promise<Record<string, any> | null> {
  const [h, p, s] = String(idToken || '').split('.');
  if (!h || !p || !s) return null;
  try {
    const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    if (header.alg !== 'RS256') return null;
    const jwk = (await firebaseKeys())[header.kid];
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, Buffer.from(s, 'base64url'), new TextEncoder().encode(`${h}.${p}`));
    const now = nowMs / 1000;
    if (!ok || payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (payload.exp < now || payload.iat > now + 300 || !payload.sub) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Baca role staf dari dokumen Firestore users/{uid} memakai token pengguna itu sendiri. */
async function firestoreProfile(uid: string, idToken: string): Promise<{ roleId: string; nama?: string; aktif: boolean } | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/users/${encodeURIComponent(uid)}`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${idToken}` }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const f = ((await res.json()) as any).fields || {};
    return { roleId: f.roleId?.stringValue || 'viewer', nama: f.nama?.stringValue, aktif: f.aktif?.booleanValue !== false };
  } catch {
    return null;
  }
}

// --- Middleware & rute ------------------------------------------------------------------

function verifyGatewayAssertion(raw: unknown, req: express.Request): StaffIdentity | null {
  if (typeof raw !== 'string' || raw.length > 16_384) return null;
  const [prefix, payload, signature, ...rest] = raw.split('.');
  if (prefix !== 'gwy' || !payload || !signature || rest.length) return null;
  const expected = Buffer.from(hmac(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      data.method !== req.method.toUpperCase() ||
      data.path !== req.path ||
      typeof data.exp !== 'number' ||
      data.exp * 1000 < Date.now()
    ) return null;
    const user = data.user;
    if (
      !user ||
      !['id', 'username', 'nama', 'roleId', 'email'].every((key) => typeof user[key] === 'string') ||
      !['password', 'firebase'].includes(user.provider)
    ) return null;
    return {
      id: user.id,
      username: user.username,
      nama: user.nama,
      roleId: user.roleId,
      email: user.email,
      provider: user.provider,
    };
  } catch {
    return null;
  }
}

export function isStaffApi(path: string): boolean {
  return STAFF_API_PREFIXES.some((p) => path.startsWith(p)) && !PUBLIC_STAFF_PATHS.has(path);
}

export function staffFromRequest(req: express.Request): StaffIdentity | null {
  const raw = req.headers['x-staff-token'] || (typeof req.query.staff_token === 'string' ? req.query.staff_token : '');
  return verifyStaffToken(Array.isArray(raw) ? raw[0] : raw);
}

type AuditFn = (entry: {
  user: string;
  role: string;
  action: string;
  module: string;
  ip: string;
  status: 'SUCCESS' | 'FAILED' | 'WARNING';
  details: string;
}) => void;

const failedLogins = new Map<string, { count: number; until: number }>();
const staffRequestHistory = new Map<string, number[]>();
const STAFF_RATE_LIMIT_WINDOW_MS = 60_000;
const STAFF_RATE_LIMIT_MAX_REQUESTS = 180;
const STAFF_RATE_LIMIT_MAX_CLIENTS = 10_000;

function consumeStaffApiRateLimit(clientIp: string, now = Date.now()) {
  const history = (staffRequestHistory.get(clientIp) || []).filter(
    (timestamp) => now - timestamp < STAFF_RATE_LIMIT_WINDOW_MS,
  );
  staffRequestHistory.delete(clientIp);

  const limited = history.length >= STAFF_RATE_LIMIT_MAX_REQUESTS;
  if (!limited) history.push(now);
  staffRequestHistory.set(clientIp, history);

  if (staffRequestHistory.size > STAFF_RATE_LIMIT_MAX_CLIENTS) {
    for (const [key, timestamps] of staffRequestHistory) {
      if (timestamps.length === 0 || now - timestamps[timestamps.length - 1] >= STAFF_RATE_LIMIT_WINDOW_MS) {
        staffRequestHistory.delete(key);
      }
      if (staffRequestHistory.size <= STAFF_RATE_LIMIT_MAX_CLIENTS) break;
    }
    while (staffRequestHistory.size > STAFF_RATE_LIMIT_MAX_CLIENTS) {
      const oldestClient = staffRequestHistory.keys().next().value;
      if (!oldestClient) break;
      staffRequestHistory.delete(oldestClient);
    }
  }

  return {
    limited,
    remaining: Math.max(0, STAFF_RATE_LIMIT_MAX_REQUESTS - history.length),
    retryAfter: limited
      ? Math.max(
          1,
          Math.ceil((history[0] + STAFF_RATE_LIMIT_WINDOW_MS - now) / 1000),
        )
      : 0,
  };
}

export function registerStaffAuth(app: express.Express, opts: { audit?: AuditFn } = {}) {
  ensurePersisted();
  const audit = opts.audit;
  const ip = (req: express.Request) => String(req.headers['cf-connecting-ip'] || req.ip || '-');

  // 1. Gerbang API staf + audit otomatis untuk permintaan yang mengubah data
  app.use((req, res, next) => {
    if (!isStaffApi(req.path)) return next();
    const rateLimit = consumeStaffApiRateLimit(ip(req));
    res.setHeader('X-RateLimit-Limit', String(STAFF_RATE_LIMIT_MAX_REQUESTS));
    res.setHeader('X-RateLimit-Remaining', String(rateLimit.remaining));
    if (rateLimit.limited) {
      res.setHeader('Retry-After', String(rateLimit.retryAfter));
      return res.status(429).json({
        success: false,
        code: 'STAFF_RATE_LIMITED',
        message: 'Terlalu banyak permintaan API staf. Coba lagi sebentar.',
      });
    }
    const assertion = req.headers['x-python-staff-assertion'];
    const assertedStaff = assertion === undefined
      ? null
      : verifyGatewayAssertion(assertion, req);
    if (assertion !== undefined && !assertedStaff) {
      return res.status(401).json({ success: false, code: 'STAFF_AUTH_REQUIRED', message: 'Sesi staf tidak valid atau kedaluwarsa. Silakan masuk ulang.' });
    }
    const staff = assertedStaff || staffFromRequest(req);
    if (!staff) {
      return res.status(401).json({ success: false, code: 'STAFF_AUTH_REQUIRED', message: 'Sesi staf tidak valid atau kedaluwarsa. Silakan masuk ulang.' });
    }
    if (!assertedStaff && staff.roleId === 'viewer' && req.method !== 'GET') {
      return res.status(403).json({ success: false, message: 'Akun viewer hanya bisa membaca data.' });
    }
    const denied = assertedStaff ? null : checkApiPermission(staff.roleId, req.method, req.path);
    if (denied) {
      return res.status(403).json({
        success: false,
        code: 'MODULE_FORBIDDEN',
        modules: denied.modules,
        message: `Role Anda tidak punya akses ke modul ${denied.modules.join(' / ')}.`,
      });
    }
    req.staff = staff;
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      res.on('finish', () =>
        audit?.({
          user: `${staff.nama} (${staff.username})`,
          role: getRoleById(staff.roleId)?.nama || staff.roleId,
          action: `${req.method} ${req.path}`,
          module: 'API Aplikasi Inti',
          ip: ip(req),
          status: res.statusCode < 400 ? 'SUCCESS' : 'FAILED',
          details: `HTTP ${res.statusCode}`,
        }),
      );
    }
    next();
  });

  const authed = (req: express.Request, res: express.Response): StaffIdentity | null => {
    const s = staffFromRequest(req);
    if (!s) res.status(401).json({ success: false, code: 'STAFF_AUTH_REQUIRED', message: 'Sesi staf tidak valid. Silakan masuk ulang.' });
    return s;
  };
  const admin = (req: express.Request, res: express.Response): StaffIdentity | null => {
    const s = authed(req, res);
    if (s && !ADMIN_ROLES.includes(s.roleId)) {
      res.status(403).json({ success: false, message: 'Hanya admin yang bisa mengelola akun staf.' });
      return null;
    }
    return s;
  };
  const respondSession = (res: express.Response, who: StaffIdentity, extra: Record<string, unknown> = {}) => {
    const { token, expiresAt } = issueStaffToken(who);
    return res.json({ success: true, token, expires_at: expiresAt, user: who, ...extra });
  };

  // 1b. Matriks izin role (disimpan di server, menggantikan localStorage)
  app.get('/api/staff/permissions', (req, res) => {
    const s = authed(req, res);
    if (!s) return;
    const overrides = permissionOverrides();
    res.json({ success: true, overrides, roleId: s.roleId, modules: effectiveModules(s.roleId, overrides) });
  });

  app.put('/api/staff/permissions/:roleId', (req, res) => {
    const s = admin(req, res);
    if (!s) return;
    const result = setRoleModules(req.params.roleId, req.body?.modules);
    if (!Array.isArray(result)) return res.status(result.status).json({ success: false, message: result.message });
    audit?.({
      user: `${s.nama} (${s.username})`, role: getRoleById(s.roleId)?.nama || s.roleId,
      action: `PUT /api/staff/permissions/${req.params.roleId}`, module: 'Roles & Permissions', ip: ip(req),
      status: 'SUCCESS', details: `${result.length} modul`,
    });
    res.json({ success: true, roleId: req.params.roleId, modules: result });
  });

  app.delete('/api/staff/permissions/:roleId', (req, res) => {
    const s = admin(req, res);
    if (!s) return;
    const reset = resetRoleModules(req.params.roleId);
    audit?.({
      user: `${s.nama} (${s.username})`, role: getRoleById(s.roleId)?.nama || s.roleId,
      action: `DELETE /api/staff/permissions/${req.params.roleId}`, module: 'Roles & Permissions', ip: ip(req),
      status: 'SUCCESS', details: reset ? 'kembali ke bawaan' : 'tidak ada override',
    });
    res.json({ success: true, roleId: req.params.roleId, modules: effectiveModules(req.params.roleId, permissionOverrides()) });
  });

  // 2. Login akun lokal
  app.post('/api/staff/session/password', async (req, res) => {
    const identifier = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!identifier || !password) return res.status(400).json({ success: false, message: 'Username dan kata sandi wajib diisi.' });
    const lock = failedLogins.get(identifier);
    if (lock && lock.count >= 5 && lock.until > Date.now()) {
      return res.status(429).json({ success: false, message: 'Terlalu banyak percobaan gagal. Coba lagi dalam 15 menit.' });
    }
    const acc = findByLogin(identifier);
    const ok = !!acc && (await verifyPassword(password, acc.passwordHash));
    if (!acc || !ok) {
      const cur = failedLogins.get(identifier);
      failedLogins.set(identifier, { count: (cur && cur.until > Date.now() ? cur.count : 0) + 1, until: Date.now() + 15 * 60_000 });
      audit?.({ user: identifier, role: '-', action: 'STAFF_LOGIN', module: 'Autentikasi Staf', ip: ip(req), status: 'FAILED', details: 'Username atau kata sandi salah.' });
      return res.status(401).json({ success: false, message: 'Username atau kata sandi salah.' });
    }
    if (!acc.aktif) return res.status(403).json({ success: false, message: 'Akun staf dinonaktifkan. Hubungi administrator.' });
    failedLogins.delete(identifier);
    const who: StaffIdentity = { id: acc.id, username: acc.username, nama: acc.nama, roleId: acc.roleId, email: acc.email, provider: 'password' };
    audit?.({ user: `${acc.nama} (${acc.username})`, role: acc.roleId, action: 'STAFF_LOGIN', module: 'Autentikasi Staf', ip: ip(req), status: 'SUCCESS', details: 'Login akun lokal.' });
    return respondSession(res, who, { mustChangePassword: !!acc.mustChangePassword, secretConfigured: staffSecret().configured });
  });

  // 3. Login Firebase (Google / email) → role dari Firestore users/{uid}
  app.post('/api/staff/session/firebase', async (req, res) => {
    const idToken = String(req.body?.idToken || '');
    const claims = await verifyFirebaseIdToken(idToken);
    if (!claims) return res.status(401).json({ success: false, message: 'Token Firebase tidak valid.' });
    const email = String(claims.email || '').toLowerCase();
    const local = email ? listStaffAccounts().find((a) => a.email.toLowerCase() === email) : undefined;
    const profile = await firestoreProfile(String(claims.sub), idToken);
    if (profile && !profile.aktif) return res.status(403).json({ success: false, message: 'Akun dinonaktifkan. Hubungi administrator.' });
    const roleId = profile?.roleId && getRoleById(profile.roleId) ? profile.roleId : local?.aktif ? local.roleId : 'viewer';
    const who: StaffIdentity = {
      id: String(claims.sub),
      username: email.split('@')[0] || String(claims.sub),
      nama: profile?.nama || String(claims.name || '') || local?.nama || email,
      roleId,
      email,
      provider: 'firebase',
    };
    audit?.({ user: `${who.nama} (${email})`, role: roleId, action: 'STAFF_LOGIN', module: 'Autentikasi Staf', ip: ip(req), status: 'SUCCESS', details: 'Login Firebase.' });
    return respondSession(res, who);
  });

  app.get('/api/staff/session', (req, res) => {
    const s = authed(req, res);
    if (s) res.json({ success: true, user: s });
  });

  // 4. Manajemen akun lokal (admin) & ganti kata sandi sendiri
  app.get('/api/staff/users', (req, res) => {
    if (!admin(req, res)) return;
    res.json({ success: true, users: listStaffAccounts().map(publicAccount) });
  });

  app.post('/api/staff/users', async (req, res) => {
    const me = admin(req, res);
    if (!me) return;
    const b = req.body || {};
    const username = String(b.username || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) return res.status(400).json({ success: false, message: 'Username 3–40 karakter (huruf kecil, angka, . _ -).' });
    if (password.length < 8) return res.status(400).json({ success: false, message: 'Kata sandi minimal 8 karakter.' });
    if (!getRoleById(String(b.roleId))) return res.status(400).json({ success: false, message: 'Peran tidak dikenal.' });
    if (b.roleId === 'super_admin' && me.roleId !== 'super_admin') return res.status(403).json({ success: false, message: 'Hanya super admin yang bisa membuat super admin.' });
    if (findByLogin(username) || (b.email && findByLogin(String(b.email)))) return res.status(409).json({ success: false, message: 'Username atau email sudah dipakai.' });
    const acc: StaffAccount = {
      id: 'u_' + Date.now().toString(36),
      username,
      nama: String(b.nama || username).slice(0, 120),
      roleId: String(b.roleId),
      email: String(b.email || `${username}@myitaru.id`).toLowerCase().slice(0, 160),
      aktif: b.aktif !== false,
      dibuatPada: new Date().toISOString().slice(0, 10),
      mustChangePassword: true,
      passwordHash: await hashPassword(password),
    };
    overrides.set(acc.id, acc);
    res.status(201).json({ success: true, user: publicAccount(acc) });
  });

  app.put('/api/staff/users/:id', async (req, res) => {
    const me = admin(req, res);
    if (!me) return;
    const acc = listStaffAccounts().find((a) => a.id === req.params.id);
    if (!acc) return res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' });
    const b = req.body || {};
    const next: StaffAccount = { ...acc };
    if (b.nama !== undefined) next.nama = String(b.nama).slice(0, 120);
    if (b.email !== undefined) next.email = String(b.email).toLowerCase().slice(0, 160);
    if (b.aktif !== undefined) next.aktif = !!b.aktif;
    if (b.roleId !== undefined) {
      if (!getRoleById(String(b.roleId))) return res.status(400).json({ success: false, message: 'Peran tidak dikenal.' });
      if ((b.roleId === 'super_admin' || acc.roleId === 'super_admin') && me.roleId !== 'super_admin') {
        return res.status(403).json({ success: false, message: 'Hanya super admin yang bisa mengubah peran super admin.' });
      }
      next.roleId = String(b.roleId);
    }
    if (b.password) {
      if (String(b.password).length < 8) return res.status(400).json({ success: false, message: 'Kata sandi minimal 8 karakter.' });
      next.passwordHash = await hashPassword(String(b.password));
      next.mustChangePassword = true;
    }
    overrides.set(acc.id, next);
    res.json({ success: true, user: publicAccount(next) });
  });

  app.delete('/api/staff/users/:id', (req, res) => {
    const me = admin(req, res);
    if (!me) return;
    if (req.params.id === me.id) return res.status(400).json({ success: false, message: 'Tidak bisa menghapus akun sendiri.' });
    if (!listStaffAccounts().some((a) => a.id === req.params.id)) return res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' });
    overrides.set(req.params.id, { id: req.params.id, deleted: true });
    res.json({ success: true });
  });

  app.post('/api/staff/password', async (req, res) => {
    const me = authed(req, res);
    if (!me) return;
    if (me.provider !== 'password') return res.status(400).json({ success: false, message: 'Akun Google/Firebase mengganti kata sandi lewat Firebase.' });
    const acc = listStaffAccounts().find((a) => a.id === me.id);
    if (!acc || !(await verifyPassword(String(req.body?.current || ''), acc.passwordHash))) {
      return res.status(400).json({ success: false, message: 'Kata sandi lama salah.' });
    }
    const pw = String(req.body?.password || '');
    if (pw.length < 8) return res.status(400).json({ success: false, message: 'Kata sandi baru minimal 8 karakter.' });
    overrides.set(acc.id, { ...acc, passwordHash: await hashPassword(pw), mustChangePassword: false });
    audit?.({ user: `${acc.nama} (${acc.username})`, role: acc.roleId, action: 'STAFF_PASSWORD_CHANGE', module: 'Autentikasi Staf', ip: ip(req), status: 'SUCCESS', details: 'Kata sandi diganti.' });
    res.json({ success: true, message: 'Kata sandi berhasil diganti.' });
  });
}

/** Untuk test. */
export function _resetStaffAuthForTests() {
  overrides.clear();
  failedLogins.clear();
  staffRequestHistory.clear();
  persisted = false;
  jwksCache = null;
}

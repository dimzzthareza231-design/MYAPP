// MYITARU full-app Worker: serves the Vite SPA from static assets and runs the
// existing Express API (server.ts) through Cloudflare's Node HTTP bridge.
import { httpServerHandler } from 'cloudflare:node';
import '../../server';
import { isAllowed, siteOf } from './access';
import { configurePersistence, syncFromDb, flushToDb, persistenceEnabled } from '../../src/server/persistence';
import { configurePatientRegistry, flushPatientRegistry } from '../../src/server/patientRegistry';
import { runDueReminders } from '../../src/server/recoveryRoutes';
import {
  authorizeLegacyApi,
  proxyPythonApi,
  resolvePythonApiOrigin,
} from './pythonApiRouting';

const api = httpServerHandler({ port: 3000 });

// Each subdomain opens its own app inside the same SPA.
const HOME: Record<string, string> = {
  'app.myitaru.my.id': '/staff/login',
  'karyawan.myitaru.my.id': '/portal-karyawan',
  'db-inti.myitaru.my.id': '/staff/login',
  'db-karyawan.myitaru.my.id': '/portal-karyawan',
};

// Static files live in KV (uploaded by upload_assets.py from dist/).
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', ico: 'image/x-icon', webp: 'image/webp',
  woff2: 'font/woff2', txt: 'text/plain; charset=utf-8',
};

async function serveAsset(url: URL, kv: KVNamespace): Promise<Response> {
  let key = url.pathname;
  let body = key === '/' ? null : await kv.get(key, 'arrayBuffer');
  if (!body) {
    // Missing file with an extension is a real 404; anything else is an SPA route.
    if (/\.[a-z0-9]+$/i.test(key) && key !== '/') return new Response('Not found', { status: 404 });
    key = '/index.html';
    body = await kv.get(key, 'arrayBuffer');
    if (!body) return new Response('index.html missing', { status: 500 });
  }
  const ext = key.split('.').pop()!.toLowerCase();
  const immutable = key.startsWith('/assets/');
  return new Response(body, {
    headers: {
      'content-type': TYPES[ext] || 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
  });
}

function notFound(pathname: string): Response {
  const headers = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  if (pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { ...headers, 'content-type': 'application/json' } });
  }
  return new Response(
    '<!doctype html><meta charset="utf-8"><title>404 · MYITARU</title><body style="font-family:system-ui;text-align:center;padding:4rem"><h1>404</h1><p>Halaman tidak ditemukan.</p><a href="/">Kembali ke beranda</a></body>',
    { status: 404, headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } },
  );
}

interface Env {
  ASSETS_KV: KVNamespace;
  DB_INTI?: D1Database;
  DB_PUBLIK?: D1Database;
  DB_KARYAWAN?: D1Database;
  DB_PASIEN?: D1Database;
  PYTHON_API_ORIGIN?: string;
}

function usesPythonApi(pathname: string): boolean {
  return ['/api/ai', '/api/staff'].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

const PYTHON_AUTH_PATHS = ['/api/v1/', '/api/satusehat/', '/api/vclaim/', '/api/cloudflare/'];

function isProtectedLegacyApi(pathname: string): boolean {
  return pathname !== '/api/v1/health' && PYTHON_AUTH_PATHS.some((prefix) => pathname.startsWith(prefix));
}

// Jalankan API dengan data tersinkron dari D1, lalu simpan perubahan setelah respons.
async function handleApi(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  configurePersistence({ inti: env.DB_INTI, publik: env.DB_PUBLIK, karyawan: env.DB_KARYAWAN });
  configurePatientRegistry(env.DB_PASIEN);
  if (!persistenceEnabled()) return api.fetch(req, env, ctx);
  try {
    await syncFromDb();
  } catch (err) {
    console.error('[persistence] sync gagal:', err);
  }
  const res = await api.fetch(req, env, ctx);
  // Respons streaming (SSE) tetap jalan; simpan perubahan di latar belakang.
  ctx.waitUntil(
    flushToDb()
      .catch((err) => console.error('[persistence] simpan gagal:', err))
      .then(() => flushPatientRegistry())
      .catch((err) => console.error('[pasien-db] simpan gagal:', err)),
  );
  return res;
}

export default {
  // Cron tiap 10 menit: kirim pengingat minum obat yang jatuh tempo (WhatsApp)
  async scheduled(_event: unknown, env: Env, ctx: ExecutionContext) {
    configurePersistence({ inti: env.DB_INTI, publik: env.DB_PUBLIK, karyawan: env.DB_KARYAWAN });
    configurePatientRegistry(env.DB_PASIEN);
    if (!persistenceEnabled()) return;
    await syncFromDb();
    const result = await runDueReminders();
    if (result.sent || result.skipped) console.log('[pengingat-obat]', result);
    ctx.waitUntil(flushToDb().then(() => flushPatientRegistry()).catch((err) => console.error('[pengingat-obat] simpan gagal:', err)));
  },

  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (url.hostname === 'www.myitaru.my.id') {
      url.hostname = 'myitaru.my.id';
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === '/robots.txt' && siteOf(url.hostname) !== 'publik') {
      return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
    }
    const home = HOME[url.hostname];
    if (home && url.pathname === '/') return Response.redirect(new URL(home, url).toString(), 302);
    // Pisahkan web publik, aplikasi inti, dan aplikasi karyawan per domain
    if (!isAllowed(siteOf(url.hostname), url.pathname)) return notFound(url.pathname);
    if (url.pathname.startsWith('/api/')) {
      const origin = resolvePythonApiOrigin(env.PYTHON_API_ORIGIN);
      if (usesPythonApi(url.pathname)) {
        if (origin instanceof Response) return origin;
        if (origin) return proxyPythonApi(req, origin);
      }
      if (isProtectedLegacyApi(url.pathname)) {
        if (origin instanceof Response) return origin;
        if (origin) {
          const authorization = await authorizeLegacyApi(req, origin);
          if (authorization.response) return authorization.response;
          if (authorization.request) req = authorization.request;
        }
      }
      return handleApi(req, env, ctx);
    }
    const res = await serveAsset(url, env.ASSETS_KV);
    // Domain internal tidak boleh diindeks mesin pencari
    if (siteOf(url.hostname) !== 'publik') res.headers.set('x-robots-tag', 'noindex, nofollow');
    return res;
  },
};

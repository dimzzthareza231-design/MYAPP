// MYITARU full-app Worker: serves the Vite SPA from static assets and runs the
// existing Express API (server.ts) through Cloudflare's Node HTTP bridge.
import { httpServerHandler } from 'cloudflare:node';
import '../../server';

const api = httpServerHandler({ port: 3000 });

// Each subdomain opens its own app inside the same SPA.
const HOME: Record<string, string> = {
  'app.myitaru.my.id': '/staff/login',
  'karyawan.myitaru.my.id': '/portal-karyawan',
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

export default {
  async fetch(req: Request, env: { ASSETS_KV: KVNamespace }, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (url.hostname === 'www.myitaru.my.id') {
      url.hostname = 'myitaru.my.id';
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname.startsWith('/api/')) return api.fetch(req, env, ctx);
    const home = HOME[url.hostname];
    if (home && url.pathname === '/') return Response.redirect(new URL(home, url).toString(), 302);
    return serveAsset(url, env.ASSETS_KV);
  },
};

// Minimal read-only health API per D1 database (no arbitrary SQL exposed).
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const h = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
    if (url.pathname === '/' || url.pathname === '/health') {
      try {
        const meta = await env.DB.prepare('SELECT key, value FROM _meta').all();
        const t = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").all();
        return new Response(JSON.stringify({ ok: true, service: env.SERVICE_NAME, meta: meta.results, tables: t.results.map(r => r.name) }), { headers: h });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500, headers: h });
      }
    }
    return new Response(JSON.stringify({ ok: false, error: 'not_found' }), { status: 404, headers: h });
  }
};

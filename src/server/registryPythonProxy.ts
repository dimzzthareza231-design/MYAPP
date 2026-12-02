import type { Express, NextFunction, Request, Response } from 'express';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export interface RegistryPythonProxyOptions {
  enabled: boolean;
  baseUrl?: string;
  isProduction?: boolean;
  fetchImpl?: typeof fetch;
}

function localBaseUrl(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== 'http:' ||
    !LOCAL_HOSTS.has(url.hostname) ||
    url.pathname !== '/' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Registry Python proxy must target a local HTTP server.');
  }
  return url;
}

export function registerRegistryPythonProxy(app: Express, options: RegistryPythonProxyOptions) {
  if (!options.enabled) return;
  if (options.isProduction) {
    throw new Error('Registry Python proxy is only available outside production.');
  }

  const baseUrl = localBaseUrl(options.baseUrl || 'http://127.0.0.1:8000');
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  app.use('/api/python/registry', async (req: Request, res: Response, next: NextFunction) => {
    if (!['GET', 'POST'].includes(req.method)) return next();
    if (req.method === 'POST' && !req.is('application/json')) {
      return res.status(415).json({
        success: false,
        code: 'REGISTRY_PROXY_JSON_REQUIRED',
        message: 'Permintaan registry harus menggunakan JSON.',
      });
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (req.method === 'POST') headers['Content-Type'] = 'application/json';
    const staffToken = req.get('X-Staff-Token');
    if (staffToken) headers['X-Staff-Token'] = staffToken;

    try {
      const upstream = await fetchImpl(new URL(req.originalUrl, baseUrl), {
        method: req.method,
        headers,
        ...(req.method === 'POST' ? { body: JSON.stringify(req.body ?? {}) } : {}),
        signal: AbortSignal.timeout(10_000),
      });
      const contentType = upstream.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(upstream.status).send(await upstream.text());
    } catch (error) {
      console.error(
        '[REGISTRY-PYTHON-PROXY] upstream request failed',
        error instanceof Error ? error.name : 'UnknownError',
      );
      return res.status(502).json({
        success: false,
        code: 'REGISTRY_PYTHON_UNAVAILABLE',
        message: 'Backend registry Python lokal tidak tersedia.',
      });
    }
  });
}

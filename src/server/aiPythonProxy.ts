import type { Express, NextFunction, Request, Response } from 'express';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export interface AiPythonProxyOptions {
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
    throw new Error('AI Python proxy must target a local HTTP server.');
  }
  return url;
}

export function registerAiPythonProxy(app: Express, options: AiPythonProxyOptions) {
  if (!options.enabled) return;
  if (options.isProduction) {
    throw new Error('AI Python proxy is only available outside production.');
  }

  const baseUrl = localBaseUrl(options.baseUrl || 'http://127.0.0.1:8000');
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  app.use('/api/ai', async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'POST') return next();
    if (!req.is('application/json')) {
      return res.status(415).json({
        success: false,
        code: 'AI_PROXY_JSON_REQUIRED',
        message: 'Permintaan AI harus menggunakan JSON.',
      });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const staffToken = req.get('X-Staff-Token');
    if (staffToken) headers['X-Staff-Token'] = staffToken;

    try {
      const upstream = await fetchImpl(new URL(req.originalUrl, baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify(req.body ?? {}),
        signal: AbortSignal.timeout(35_000),
      });
      const contentType = upstream.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(upstream.status).send(await upstream.text());
    } catch (error) {
      console.error(
        '[AI-PYTHON-PROXY] upstream request failed',
        error instanceof Error ? error.name : 'UnknownError',
      );
      return res.status(502).json({
        success: false,
        code: 'AI_PYTHON_UNAVAILABLE',
        message: 'Backend AI Python lokal tidak tersedia.',
      });
    }
  });
}

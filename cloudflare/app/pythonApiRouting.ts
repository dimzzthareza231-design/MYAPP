export function resolvePythonApiOrigin(configuredOrigin: string | undefined): URL | Response | null {
  const value = configuredOrigin?.trim();
  if (!value) return null;

  let origin: URL;
  try {
    origin = new URL(value);
  } catch {
    return routingError('PYTHON_API_MISCONFIGURED', 503);
  }
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  ) {
    return routingError('PYTHON_API_MISCONFIGURED', 503);
  }
  return origin;
}

function routingError(code: string, status: number): Response {
  return new Response(
    JSON.stringify({ success: false, code }),
    { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
  );
}

export async function proxyPythonApi(
  req: Request,
  origin: URL,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const incoming = new URL(req.url);
  const target = new URL(`${incoming.pathname}${incoming.search}`, origin);
  const headers = new Headers(req.headers);
  headers.delete('host');
  const requestInit: RequestInit & { duplex?: 'half' } = {
    method: req.method,
    headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body,
    redirect: 'manual',
  };
  if (requestInit.body) requestInit.duplex = 'half';
  const upstreamRequest = new Request(target, requestInit);
  try {
    const response = await fetchImpl(upstreamRequest);
    if (response.status >= 300 && response.status < 400) {
      return routingError('PYTHON_API_REDIRECT_REJECTED', 502);
    }
    return response;
  } catch (error) {
    console.error('[python-api] upstream request failed:', error);
    return routingError('PYTHON_API_UNAVAILABLE', 503);
  }
}

export async function authorizeLegacyApi(
  req: Request,
  origin: URL,
  fetchImpl: typeof fetch = fetch,
): Promise<{ request?: Request; response?: Response }> {
  const incoming = new URL(req.url);
  const token = req.headers.get('x-staff-token') || incoming.searchParams.get('staff_token') || '';
  let authorization: Response;
  try {
    authorization = await fetchImpl(new Request(new URL('/api/staff/authorize', origin), {
      method: 'POST',
      headers: new Headers({ 'content-type': 'application/json', 'x-staff-token': token }),
      body: JSON.stringify({ method: req.method, path: incoming.pathname }),
      redirect: 'manual',
    }));
  } catch (error) {
    console.error('[python-auth] upstream request failed:', error);
    return { response: routingError('PYTHON_AUTH_UNAVAILABLE', 503) };
  }
  if (!authorization.ok) {
    if (authorization.status >= 300 && authorization.status < 400) {
      return { response: routingError('PYTHON_AUTH_REDIRECT_REJECTED', 502) };
    }
    return { response: authorization };
  }

  let result: { assertion?: unknown };
  try {
    result = await authorization.json() as { assertion?: unknown };
  } catch {
    return { response: routingError('PYTHON_AUTH_INVALID_RESPONSE', 503) };
  }
  if (typeof result.assertion !== 'string' || result.assertion.length > 16_384) {
    return { response: routingError('PYTHON_AUTH_INVALID_RESPONSE', 503) };
  }
  const forwardedHeaders = new Headers(req.headers);
  forwardedHeaders.delete('x-python-staff-assertion');
  forwardedHeaders.set('x-python-staff-assertion', result.assertion);
  return { request: new Request(req, { headers: forwardedHeaders }) };
}

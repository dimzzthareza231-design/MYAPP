import type express from 'express';

const SATUSEHAT_BASE_URL = 'https://api-satusehat-stg.dto.kemkes.go.id';
const FHIR_BASE_URL = `${SATUSEHAT_BASE_URL}/fhir-r4/v1`;
const NIK_IDENTIFIER = 'https://fhir.kemkes.go.id/id/nik';
const IHS_IDENTIFIER = 'https://fhir.kemkes.go.id/id/ihs-number';
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BUNDLE_ENTRIES = 50;
const MAX_BUNDLE_BYTES = 1_000_000;

interface SatuSehatConfig {
  clientId: string;
  clientSecret: string;
  orgId: string;
}

interface CachedToken {
  value: string;
  expiresAt: number;
}

interface LookupResult {
  id: string;
  ihsNumber: string;
  name: string;
  gender?: string;
  birthDate?: string;
}

interface FhirBundle {
  resourceType: 'Bundle';
  type: 'transaction';
  entry: Array<Record<string, unknown>>;
}

class SatuSehatError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let cachedToken: CachedToken | null = null;

function config(): SatuSehatConfig {
  return {
    clientId: process.env.SATUSEHAT_CLIENT_ID?.trim() || '',
    clientSecret: process.env.SATUSEHAT_CLIENT_SECRET?.trim() || '',
    orgId: process.env.SATUSEHAT_ORG_ID?.trim() || '',
  };
}

export function satuSehatStatus() {
  const credentials = config();
  return {
    configured: Boolean(credentials.clientId && credentials.clientSecret && credentials.orgId),
    clientIdConfigured: Boolean(credentials.clientId),
    clientSecretConfigured: Boolean(credentials.clientSecret),
    environment: 'sandbox' as const,
    organizationConfigured: Boolean(credentials.orgId),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

async function jsonOrNull(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function accessToken(): Promise<string> {
  const credentials = config();
  if (!credentials.clientId || !credentials.clientSecret) {
    throw new SatuSehatError(503, 'SATUSEHAT_NOT_CONFIGURED', 'SATUSEHAT sandbox belum dikonfigurasi di Worker.');
  }

  if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.value;

  const body = new URLSearchParams({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
  });
  let response: Response;
  try {
    response = await fetch(`${SATUSEHAT_BASE_URL}/oauth2/v1/accesstoken?grant_type=client_credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new SatuSehatError(502, 'SATUSEHAT_UNAVAILABLE', 'Tidak dapat menghubungi layanan OAuth2 SATUSEHAT sandbox.');
  }

  const payload = asRecord(await jsonOrNull(response));
  const token = typeof payload?.access_token === 'string' ? payload.access_token : '';
  const expiresIn = Number(payload?.expires_in);
  if (!response.ok || !token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    cachedToken = null;
    throw new SatuSehatError(502, 'SATUSEHAT_AUTH_FAILED', `Autentikasi SATUSEHAT gagal (HTTP ${response.status}).`);
  }

  cachedToken = { value: token, expiresAt: Date.now() + Math.max(30, expiresIn - 30) * 1000 };
  return token;
}

async function fhirRequest(url: URL, method: 'GET' | 'POST', body?: unknown): Promise<unknown> {
  const token = await accessToken();
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/fhir+json, application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new SatuSehatError(502, 'SATUSEHAT_UNAVAILABLE', 'Tidak dapat menghubungi FHIR API SATUSEHAT sandbox.');
  }

  const payload = await jsonOrNull(response);
  if (!response.ok) {
    if (response.status === 401) cachedToken = null;
    throw new SatuSehatError(502, 'SATUSEHAT_UPSTREAM_ERROR', `FHIR API SATUSEHAT menolak permintaan (HTTP ${response.status}).`);
  }
  if (payload === null) {
    throw new SatuSehatError(502, 'SATUSEHAT_INVALID_RESPONSE', 'FHIR API SATUSEHAT mengembalikan respons yang tidak valid.');
  }
  return payload;
}

function lookupResult(resourceValue: unknown): LookupResult | null {
  const resource = asRecord(resourceValue);
  if (!resource || typeof resource.id !== 'string') return null;
  const names = Array.isArray(resource.name) ? resource.name : [];
  const name = names.map(asRecord).find(Boolean);
  const nameText = typeof name?.text === 'string'
    ? name.text
    : [...(Array.isArray(name?.given) ? name.given.filter((part): part is string => typeof part === 'string') : []),
        ...(typeof name?.family === 'string' ? [name.family] : [])].join(' ');
  const identifiers = Array.isArray(resource.identifier) ? resource.identifier : [];
  const ihs = identifiers.map(asRecord).find((item) => item?.system === IHS_IDENTIFIER);

  return {
    id: resource.id,
    ihsNumber: typeof ihs?.value === 'string' ? ihs.value : resource.id,
    name: nameText || 'Nama tidak tersedia',
    ...(typeof resource.gender === 'string' ? { gender: resource.gender } : {}),
    ...(typeof resource.birthDate === 'string' ? { birthDate: resource.birthDate } : {}),
  };
}

async function lookup(resourceType: 'Patient' | 'Practitioner', nik: string): Promise<LookupResult[]> {
  const url = new URL(`${FHIR_BASE_URL}/${resourceType}`);
  url.searchParams.set('identifier', `${NIK_IDENTIFIER}|${nik}`);
  const payload = asRecord(await fhirRequest(url, 'GET'));
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  return entries
    .map((entry) => lookupResult(asRecord(entry)?.resource))
    .filter((result): result is LookupResult => result !== null);
}

function validateBundle(value: unknown): FhirBundle {
  const bundle = asRecord(value);
  if (bundle?.resourceType !== 'Bundle' || bundle.type !== 'transaction' || !Array.isArray(bundle.entry)) {
    throw new SatuSehatError(400, 'FHIR_BUNDLE_INVALID', 'Body harus berupa FHIR Bundle bertipe transaction.');
  }
  if (bundle.entry.length === 0 || bundle.entry.length > MAX_BUNDLE_ENTRIES) {
    throw new SatuSehatError(400, 'FHIR_BUNDLE_INVALID', `Bundle harus berisi 1–${MAX_BUNDLE_ENTRIES} entry.`);
  }
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > MAX_BUNDLE_BYTES) {
    throw new SatuSehatError(413, 'FHIR_BUNDLE_TOO_LARGE', 'Ukuran Bundle melebihi 1 MB.');
  }

  for (const rawEntry of bundle.entry) {
    const entry = asRecord(rawEntry);
    const resource = asRecord(entry?.resource);
    const request = asRecord(entry?.request);
    const resourceType = resource?.resourceType;
    const method = request?.method;
    const path = request?.url;
    if (typeof resourceType !== 'string' || typeof method !== 'string' || typeof path !== 'string') {
      throw new SatuSehatError(400, 'FHIR_BUNDLE_INVALID', 'Setiap entry wajib berisi resource dan request FHIR.');
    }

    const segments = path.split('/');
    const validResourceType = /^[A-Z][A-Za-z0-9]+$/.test(resourceType);
    const validPost = method === 'POST' && segments.length === 1 && segments[0] === resourceType;
    const validPut = method === 'PUT'
      && segments.length === 2
      && segments[0] === resourceType
      && /^[A-Za-z0-9.-]+$/.test(segments[1]);
    if (!validResourceType || resourceType !== segments[0] || (!validPost && !validPut)) {
      throw new SatuSehatError(400, 'FHIR_BUNDLE_INVALID', 'Bundle hanya menerima request POST/PUT ke resource FHIR yang cocok.');
    }
  }

  return value as FhirBundle;
}

function sendError(res: express.Response, error: unknown, next: express.NextFunction) {
  if (error instanceof SatuSehatError) {
    return res.status(error.status).json({ success: false, code: error.code, message: error.message });
  }
  return next(error);
}

export function registerSatuSehatRoutes(app: express.Express) {
  app.get('/api/v1/satusehat/status', (_req, res) => {
    res.json({ success: true, ...satuSehatStatus() });
  });

  app.post('/api/v1/satusehat/connection/check', async (_req, res, next) => {
    try {
      await accessToken();
      res.json({ success: true, connected: true, environment: 'sandbox' });
    } catch (error) {
      sendError(res, error, next);
    }
  });

  app.post('/api/v1/satusehat/patients/lookup', async (req, res, next) => {
    const nik = typeof req.body?.nik === 'string' ? req.body.nik.trim() : '';
    if (!/^\d{16}$/.test(nik)) {
      return res.status(400).json({ success: false, code: 'NIK_INVALID', message: 'NIK harus terdiri dari 16 digit.' });
    }
    try {
      res.json({ success: true, matches: await lookup('Patient', nik) });
    } catch (error) {
      sendError(res, error, next);
    }
  });

  app.post('/api/v1/satusehat/practitioners/lookup', async (req, res, next) => {
    const nik = typeof req.body?.nik === 'string' ? req.body.nik.trim() : '';
    if (!/^\d{16}$/.test(nik)) {
      return res.status(400).json({ success: false, code: 'NIK_INVALID', message: 'NIK harus terdiri dari 16 digit.' });
    }
    try {
      res.json({ success: true, matches: await lookup('Practitioner', nik) });
    } catch (error) {
      sendError(res, error, next);
    }
  });

  app.post('/api/v1/satusehat/bundle', async (req, res, next) => {
    let bundle: FhirBundle;
    try {
      bundle = validateBundle(req.body);
    } catch (error) {
      sendError(res, error, next);
      return;
    }
    try {
      const response = await fhirRequest(new URL(`${FHIR_BASE_URL}/`), 'POST', bundle);
      res.json({ success: true, response });
    } catch (error) {
      sendError(res, error, next);
    }
  });
}

export function _resetSatuSehatForTests() {
  cachedToken = null;
}

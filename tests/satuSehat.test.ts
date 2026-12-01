import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { registerSatuSehatRoutes, _resetSatuSehatForTests } from '../src/server/satuSehat.ts';

const realFetch = globalThis.fetch;
const originalEnv = {
  clientId: process.env.SATUSEHAT_CLIENT_ID,
  clientSecret: process.env.SATUSEHAT_CLIENT_SECRET,
  orgId: process.env.SATUSEHAT_ORG_ID,
};
let calls: Array<{ url: string; init?: RequestInit }> = [];
let failToken = false;

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  _resetSatuSehatForTests();
  process.env.SATUSEHAT_CLIENT_ID = 'sandbox-client';
  process.env.SATUSEHAT_CLIENT_SECRET = 'sandbox-secret';
  process.env.SATUSEHAT_ORG_ID = 'org-sandbox';
  calls = [];
  failToken = false;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/oauth2/v1/accesstoken')) {
      return failToken
        ? jsonResponse({ error: 'invalid_client' }, 401)
        : jsonResponse({ access_token: 'sandbox-access-token', expires_in: '3599' });
    }
    if (url.includes('/Patient?')) {
      return jsonResponse({
        resourceType: 'Bundle',
        entry: [{
          resource: {
            resourceType: 'Patient',
            id: 'P0001',
            identifier: [{ system: 'https://fhir.kemkes.go.id/id/ihs-number', value: 'P0001' }],
            name: [{ text: 'Pasien Sandbox' }],
            gender: 'female',
            birthDate: '2000-01-02',
          },
        }],
      });
    }
    if (url.includes('/Practitioner?')) {
      return jsonResponse({
        resourceType: 'Bundle',
        entry: [{
          resource: {
            resourceType: 'Practitioner',
            id: 'N0001',
            identifier: [{ system: 'https://fhir.kemkes.go.id/id/ihs-number', value: 'N0001' }],
            name: [{ text: 'Praktisi Sandbox' }],
            gender: 'male',
          },
        }],
      });
    }
    return jsonResponse({ resourceType: 'Bundle', type: 'transaction-response', entry: [] });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  _resetSatuSehatForTests();
  if (originalEnv.clientId === undefined) delete process.env.SATUSEHAT_CLIENT_ID;
  else process.env.SATUSEHAT_CLIENT_ID = originalEnv.clientId;
  if (originalEnv.clientSecret === undefined) delete process.env.SATUSEHAT_CLIENT_SECRET;
  else process.env.SATUSEHAT_CLIENT_SECRET = originalEnv.clientSecret;
  if (originalEnv.orgId === undefined) delete process.env.SATUSEHAT_ORG_ID;
  else process.env.SATUSEHAT_ORG_ID = originalEnv.orgId;
});

async function startApp() {
  const app = express();
  app.use(express.json());
  registerSatuSehatRoutes(app);
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, method = 'GET', body?: unknown) => {
    const response = await realFetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() as Record<string, unknown> };
  };
  return {
    call,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

test('status exposes only whether sandbox secrets are configured', async () => {
  const { call, close } = await startApp();
  try {
    const response = await call('/api/v1/satusehat/status');
    assert.equal(response.status, 200);
    assert.equal(response.data.configured, true);
    assert.equal(response.data.environment, 'sandbox');
    assert.equal(JSON.stringify(response.data).includes('sandbox-secret'), false);
  } finally {
    await close();
  }
});

test('missing Worker secrets keep integration disabled without contacting SATUSEHAT', async () => {
  delete process.env.SATUSEHAT_CLIENT_ID;
  delete process.env.SATUSEHAT_CLIENT_SECRET;
  delete process.env.SATUSEHAT_ORG_ID;
  const { call, close } = await startApp();
  try {
    const status = await call('/api/v1/satusehat/status');
    const check = await call('/api/v1/satusehat/connection/check', 'POST');
    assert.equal(status.data.configured, false);
    assert.equal(check.status, 503);
    assert.equal(check.data.code, 'SATUSEHAT_NOT_CONFIGURED');
    assert.equal(calls.length, 0);
  } finally {
    await close();
  }
});

test('patient and practitioner NIK lookups use official identifier and reuse OAuth token', async () => {
  const { call, close } = await startApp();
  try {
    const patient = await call('/api/v1/satusehat/patients/lookup', 'POST', { nik: '9271060312000001' });
    const practitioner = await call('/api/v1/satusehat/practitioners/lookup', 'POST', { nik: '7209061211900001' });
    assert.equal(patient.status, 200);
    assert.deepEqual(patient.data.matches, [{
      id: 'P0001',
      ihsNumber: 'P0001',
      name: 'Pasien Sandbox',
      gender: 'female',
      birthDate: '2000-01-02',
    }]);
    assert.equal(practitioner.status, 200);
    assert.deepEqual(practitioner.data.matches, [{
      id: 'N0001',
      ihsNumber: 'N0001',
      name: 'Praktisi Sandbox',
      gender: 'male',
    }]);
    assert.equal(calls.filter((call) => call.url.includes('/oauth2/v1/accesstoken')).length, 1);
    assert.equal(new URL(calls[1].url).searchParams.get('identifier'), 'https://fhir.kemkes.go.id/id/nik|9271060312000001');
    assert.equal(new URL(calls[2].url).searchParams.get('identifier'), 'https://fhir.kemkes.go.id/id/nik|7209061211900001');
  } finally {
    await close();
  }
});

test('lookup validates NIK before making an upstream request', async () => {
  const { call, close } = await startApp();
  try {
    const response = await call('/api/v1/satusehat/patients/lookup', 'POST', { nik: '1234' });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, 'NIK_INVALID');
    assert.equal(calls.length, 0);
  } finally {
    await close();
  }
});

test('FHIR upload accepts only bounded transaction bundles and sends to fixed sandbox endpoint', async () => {
  const { call, close } = await startApp();
  try {
    const invalid = await call('/api/v1/satusehat/bundle', 'POST', {
      resourceType: 'Bundle',
      type: 'transaction',
      entry: [{ resource: { resourceType: 'Patient' }, request: { method: 'POST', url: 'https://example.com' } }],
    });
    assert.equal(invalid.status, 400);
    assert.equal(calls.length, 0);

    const valid = await call('/api/v1/satusehat/bundle', 'POST', {
      resourceType: 'Bundle',
      type: 'transaction',
      entry: [{ resource: { resourceType: 'Encounter' }, request: { method: 'POST', url: 'Encounter' } }],
    });
    assert.equal(valid.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, 'https://api-satusehat-stg.dto.kemkes.go.id/fhir-r4/v1/');
    assert.equal(new Headers(calls[1].init?.headers).get('authorization'), 'Bearer sandbox-access-token');
    assert.equal(new Headers(calls[1].init?.headers).get('content-type'), 'application/json');
  } finally {
    await close();
  }
});

test('connection check reports failed credentials without leaking upstream response', async () => {
  failToken = true;
  const { call, close } = await startApp();
  try {
    const response = await call('/api/v1/satusehat/connection/check', 'POST');
    assert.equal(response.status, 502);
    assert.equal(response.data.code, 'SATUSEHAT_AUTH_FAILED');
    assert.equal(JSON.stringify(response.data).includes('sandbox-secret'), false);
  } finally {
    await close();
  }
});

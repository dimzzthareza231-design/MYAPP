import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizeLegacyApi,
  proxyPythonApi,
  resolvePythonApiOrigin,
} from '../cloudflare/app/pythonApiRouting.ts';

test('Python origin is opt-in and accepts only HTTPS roots', () => {
  assert.equal(resolvePythonApiOrigin(undefined), null);
  assert.equal(resolvePythonApiOrigin('  '), null);
  assert.equal(
    (resolvePythonApiOrigin('http://127.0.0.1:8000') as Response).status,
    503,
  );
  assert.equal(
    (resolvePythonApiOrigin('https://api.example.test/base') as Response).status,
    503,
  );
  assert.equal(
    (resolvePythonApiOrigin('https://api.example.test') as URL).origin,
    'https://api.example.test',
  );
});

test('Python API proxy preserves path, query, method, body, and staff token', async () => {
  const origin = new URL('https://api.example.test');
  let upstreamRequest: Request | undefined;
  const request = new Request('https://app.example.test/api/staff/users?active=1', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-staff-token': 'synthetic-token' },
    body: JSON.stringify({ username: 'test-user' }),
  });
  const response = await proxyPythonApi(request, origin, async (input) => {
    upstreamRequest = input as Request;
    return new Response('{"ok":true}', { status: 201 });
  });

  assert.equal(upstreamRequest?.url, 'https://api.example.test/api/staff/users?active=1');
  assert.equal(upstreamRequest?.method, 'POST');
  assert.equal(upstreamRequest?.headers.get('x-staff-token'), 'synthetic-token');
  assert.deepEqual(await upstreamRequest?.json(), { username: 'test-user' });
  assert.equal(response.status, 201);
});

test('legacy authorization overwrites untrusted assertion headers and binds target path', async () => {
  let authorizationRequest: Request | undefined;
  const original = new Request('https://app.example.test/api/v1/billing?staff_token=synthetic-token', {
    method: 'POST',
    headers: { 'x-python-staff-assertion': 'forged' },
    body: JSON.stringify({ amount: 10 }),
  });
  const result = await authorizeLegacyApi(
    original,
    new URL('https://api.example.test'),
    async (input) => {
      authorizationRequest = input as Request;
      return Response.json({ assertion: 'signed-assertion' });
    },
  );

  assert.equal(authorizationRequest?.url, 'https://api.example.test/api/staff/authorize');
  assert.equal(authorizationRequest?.headers.get('x-staff-token'), 'synthetic-token');
  assert.deepEqual(await authorizationRequest?.json(), {
    method: 'POST',
    path: '/api/v1/billing',
  });
  assert.equal(result.request?.headers.get('x-python-staff-assertion'), 'signed-assertion');
  assert.notEqual(result.request?.headers.get('x-python-staff-assertion'), 'forged');
  assert.deepEqual(await result.request?.json(), { amount: 10 });
});

test('legacy authorization denies upstream failures and malformed assertions', async () => {
  const origin = new URL('https://api.example.test');
  const request = new Request('https://app.example.test/api/v1/billing', { method: 'GET' });

  const denied = await authorizeLegacyApi(
    request,
    origin,
    async () => new Response('denied', { status: 403 }),
  );
  assert.equal(denied.response?.status, 403);

  const malformed = await authorizeLegacyApi(
    request,
    origin,
    async () => Response.json({ assertion: 12 }),
  );
  assert.equal(malformed.response?.status, 503);
  assert.deepEqual(await malformed.response?.json(), {
    success: false,
    code: 'PYTHON_AUTH_INVALID_RESPONSE',
  });
});

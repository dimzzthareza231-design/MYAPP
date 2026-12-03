import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Express, NextFunction, Request, Response } from 'express';
import { registerRegistryPythonProxy } from '../src/server/registryPythonProxy.ts';

function proxyHandler(options: Parameters<typeof registerRegistryPythonProxy>[1]) {
  let mountedPath = '';
  let handler: ((req: Request, res: Response, next: NextFunction) => Promise<unknown>) | undefined;
  const app = {
    use(path: string, middleware: typeof handler) {
      mountedPath = path;
      handler = middleware;
    },
  } as unknown as Express;
  registerRegistryPythonProxy(app, options);
  assert.ok(handler);
  return { mountedPath, handler };
}

test('registry proxy is isolated to its pilot namespace and forwards staff requests', async () => {
  let target: URL | undefined;
  let requestInit: RequestInit | undefined;
  const { mountedPath, handler } = proxyHandler({
    enabled: true,
    baseUrl: 'http://127.0.0.1:8000',
    fetchImpl: async (input, init) => {
      target = new URL(input.toString());
      requestInit = init;
      return new Response('{"success":true}', {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  const state: { status?: number; body?: string; headers: Record<string, string> } = {
    headers: {},
  };
  const response = {
    setHeader(name: string, value: string) {
      state.headers[name] = value;
      return this;
    },
    status(status: number) {
      state.status = status;
      return this;
    },
    send(body: string) {
      state.body = body;
      return this;
    },
    json(body: unknown) {
      state.body = JSON.stringify(body);
      return this;
    },
  } as unknown as Response;
  const request = {
    method: 'POST',
    originalUrl: '/api/python/registry/patients?source=pilot',
    body: { nama: 'Synthetic Patient' },
    is: () => 'application/json',
    get: (name: string) => (name === 'X-Staff-Token' ? 'synthetic-token' : undefined),
  } as unknown as Request;

  await handler(request, response, () => assert.fail('proxy should handle this request'));

  assert.equal(mountedPath, '/api/python/registry');
  assert.equal(target?.href, 'http://127.0.0.1:8000/api/python/registry/patients?source=pilot');
  assert.equal(requestInit?.method, 'POST');
  assert.deepEqual(JSON.parse(String(requestInit?.body)), { nama: 'Synthetic Patient' });
  assert.equal(new Headers(requestInit?.headers).get('X-Staff-Token'), 'synthetic-token');
  assert.equal(state.status, 201);
  assert.equal(state.body, '{"success":true}');
  assert.equal(state.headers['Cache-Control'], 'no-store');
});

test('registry proxy refuses non-local targets and production activation', () => {
  const app = {} as Express;

  assert.throws(
    () => registerRegistryPythonProxy(app, { enabled: true, baseUrl: 'https://example.com' }),
    /local HTTP server/,
  );
  assert.throws(
    () => registerRegistryPythonProxy(app, { enabled: true, isProduction: true }),
    /only available outside production/,
  );
});

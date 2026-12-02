import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Express, NextFunction, Request, Response } from 'express';
import { registerAiPythonProxy } from '../src/server/aiPythonProxy.ts';

function proxyHandler(options: Parameters<typeof registerAiPythonProxy>[1]) {
  let handler: ((req: Request, res: Response, next: NextFunction) => Promise<unknown>) | undefined;
  const app = {
    use(path: string, middleware: typeof handler) {
      assert.equal(path, '/api/ai');
      handler = middleware;
    },
  } as unknown as Express;
  registerAiPythonProxy(app, options);
  assert.ok(handler);
  return handler;
}

test('AI dev proxy forwards body and staff token, and relays the upstream response', async () => {
  let target: URL | undefined;
  let requestInit: RequestInit | undefined;
  const handler = proxyHandler({
    enabled: true,
    baseUrl: 'http://127.0.0.1:8000',
    fetchImpl: async (input, init) => {
      target = new URL(input.toString());
      requestInit = init;
      return new Response('{"ok":true}', {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  const state: {
    status?: number;
    body?: string;
    headers: Record<string, string>;
  } = { headers: {} };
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
    originalUrl: '/api/ai/test?source=unit-test',
    body: { note: 'synthetic-only' },
    is: () => 'application/json',
    get: (name: string) => name === 'X-Staff-Token' ? 'synthetic-token' : undefined,
  } as unknown as Request;

  await handler(request, response, () => assert.fail('proxy should handle this request'));

  assert.equal(target?.href, 'http://127.0.0.1:8000/api/ai/test?source=unit-test');
  assert.equal(requestInit?.method, 'POST');
  assert.deepEqual(JSON.parse(String(requestInit?.body)), { note: 'synthetic-only' });
  assert.equal(new Headers(requestInit?.headers).get('X-Staff-Token'), 'synthetic-token');
  assert.equal(state.status, 201);
  assert.equal(state.body, '{"ok":true}');
  assert.equal(state.headers['Content-Type'], 'application/json');
  assert.equal(state.headers['Cache-Control'], 'no-store');
});

test('AI dev proxy refuses non-local targets and production activation', () => {
  const app = {} as Express;

  assert.throws(
    () =>
      registerAiPythonProxy(app, {
        enabled: true,
        baseUrl: 'https://example.com',
      }),
    /local HTTP server/,
  );
  assert.throws(
    () =>
      registerAiPythonProxy(app, {
        enabled: true,
        isProduction: true,
      }),
    /only available outside production/,
  );
});

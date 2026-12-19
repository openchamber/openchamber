import { expect, test } from 'bun:test';

import { configureRuntimeUrlResolver } from './runtime-url';
import { answerSecretRequest, forgetSavedSecret, readSecretCard, readSecretCardAnswer, secretRoute } from './secretRequestAnswer';

const MACHINE_DIRECTORY = '/nodes/a1b2c3d4e5f6/home/me/app';
const json = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'application/json' } });
const card = { fields: ['API_TOKEN'], reused: [], saved: [], savedGlobally: [], savedInBoth: [], canSave: true, canSaveGlobally: true };

test('a machine session answers through the hub, which seals the answer, and a local one keeps its own routes', () => {
  expect(secretRoute(MACHINE_DIRECTORY, 'answer')).toEqual({ path: '/api/openchamber/nodes/a1b2c3d4e5f6/secret/answer', directory: undefined, onMachine: true });
  expect(secretRoute(MACHINE_DIRECTORY, 'forget-saved')).toEqual({ path: '/api/openchamber/nodes/a1b2c3d4e5f6/secret/forget-saved', directory: undefined, onMachine: true });
  expect(secretRoute(MACHINE_DIRECTORY, 'fields').path).toBe('/api/openchamber/nodes/a1b2c3d4e5f6/secret/fields');
  expect(secretRoute('/home/me/app', 'answer')).toEqual({ path: '/api/openchamber/secret/answer', directory: '/home/me/app', onMachine: false });
});

test('a local card is a card once the server lists it, and is read again until then', async () => {
  expect(await readSecretCardAnswer(json(200, JSON.stringify(card)), false)).toEqual({ kind: 'card', card });
  expect(await readSecretCardAnswer(json(404, JSON.stringify({ error: 'not waiting' })), false)).toBeNull();
});

test('a machine card reads what the hub allows', async () => {
  expect(await readSecretCardAnswer(json(200, JSON.stringify({ card })), true)).toEqual({ kind: 'card', card });
  expect(await readSecretCardAnswer(json(200, JSON.stringify({ card: null })), true)).toEqual({ kind: 'open' });
  expect(await readSecretCardAnswer(json(404, JSON.stringify({ error: 'not waiting', code: 'not_waiting' })), true)).toEqual({ kind: 'not-waiting' });
  expect(await readSecretCardAnswer(json(403, JSON.stringify({ error: 'plain HTTP', code: 'insecure_connection' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
  expect(await readSecretCardAnswer(json(403, JSON.stringify({ error: 'policy', code: 'enterprise_mode' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
  expect(await readSecretCardAnswer(json(409, JSON.stringify({ error: 'update', code: 'needs_update' })), true)).toEqual({ kind: 'machine-only', needsUpdate: true, retry: null });
  expect(await readSecretCardAnswer(json(403, JSON.stringify({ error: 'through another hub', code: 'no_transit' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
});

test('a machine card waits on the machine-only note while the machine is out of reach or the window is signed out, and on nothing else', async () => {
  expect(await readSecretCardAnswer(json(502, JSON.stringify({ error: 'unreachable', code: 'machine_unreachable' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: 'unreachable' });
  expect(await readSecretCardAnswer(json(401, JSON.stringify({ error: 'sign in' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: 'signed-out' });
  expect(await readSecretCardAnswer(json(502, JSON.stringify({ error: 'the machine failed', code: 'machine_refused' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
  expect(await readSecretCardAnswer(json(500, 'Internal Server Error'), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
  expect(await readSecretCardAnswer(json(503, JSON.stringify({ error: 'proxy' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });

  const realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => { throw new TypeError('Failed to fetch'); }, realFetch);
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    expect(await readSecretCard({ sessionId: 'ses_1', callId: 'call_1' }, MACHINE_DIRECTORY)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: 'unreachable' });
  } finally {
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

test('a hub older than these routes shows the machine-only note instead of reading forever', async () => {
  expect(await readSecretCardAnswer(json(404, JSON.stringify({ error: 'Not Found' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
  expect(await readSecretCardAnswer(new Response('<!doctype html><title>OpenCode</title>', { status: 200, headers: { 'content-type': 'text/html' } }), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
  expect(await readSecretCardAnswer(json(200, JSON.stringify({ sessions: {} })), true)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
});

test('a machine answer never leaves over plain HTTP to another computer, and goes out over HTTPS or to this computer', async () => {
  const sent: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    sent.push(input instanceof Request ? input.url : String(input));
    return json(200, JSON.stringify({ card }));
  }, realFetch);
  const call = { sessionId: 'ses_1', callId: 'call_1' };
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'http://192.168.1.36:3631' });
    await expect(answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, MACHINE_DIRECTORY)).rejects.toThrow('plain HTTP');
    await expect(forgetSavedSecret({ ...call, env: 'API_TOKEN' }, MACHINE_DIRECTORY)).rejects.toThrow('plain HTTP');
    expect(await readSecretCard(call, MACHINE_DIRECTORY)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: null });
    expect(sent).toEqual([]);

    for (const base of ['https://hub.example.com', 'http://127.0.0.1:3631', 'http://localhost:3631', 'http://[::1]:3631']) {
      configureRuntimeUrlResolver({ apiBaseUrl: base });
      await answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, MACHINE_DIRECTORY);
    }
    expect(sent.map((url) => new URL(url).host)).toEqual(['hub.example.com', '127.0.0.1:3631', 'localhost:3631', '[::1]:3631']);
  } finally {
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

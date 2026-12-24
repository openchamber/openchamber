import { expect, jest, test } from 'bun:test';

import { configureRuntimeUrlResolver } from './runtime-url';
import { answerSecretRequest, forgetSavedSecret, readSecretCard, readSecretCardAnswer, readSecretConnection, secretRoute } from './secretRequestAnswer';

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
    expect(await readSecretCard({ sessionId: 'ses_1', callId: 'call_1' }, MACHINE_DIRECTORY, 8_000)).toEqual({ kind: 'machine-only', needsUpdate: false, retry: 'unreachable' });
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

test('the server says whether this window may send a typed value, and a server older than that answer is judged by the window\'s address', async () => {
  const realFetch = globalThis.fetch;
  let answer = () => json(200, JSON.stringify({ canSendValues: false }));
  globalThis.fetch = Object.assign(async () => answer(), realFetch);
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'http://localhost:3631' });
    expect((await readSecretConnection(8_000))?.canSendValues).toBe(false);
    answer = () => json(200, JSON.stringify({ canSendValues: true }));
    configureRuntimeUrlResolver({ apiBaseUrl: 'http://192.168.1.36:3631' });
    expect((await readSecretConnection(8_000))?.canSendValues).toBe(true);

    answer = () => json(404, JSON.stringify({ error: 'Not Found' }));
    const judged: Array<[string, boolean | undefined]> = [];
    for (const base of ['http://192.168.1.36:3631', 'https://hub.example.com', 'http://127.0.0.1:3631', 'http://localhost:3631', 'http://[::1]:3631']) {
      configureRuntimeUrlResolver({ apiBaseUrl: base });
      judged.push([base, (await readSecretConnection(8_000))?.canSendValues]);
    }
    expect(judged).toEqual([['http://192.168.1.36:3631', false], ['https://hub.example.com', true], ['http://127.0.0.1:3631', true], ['http://localhost:3631', true], ['http://[::1]:3631', true]]);

    answer = () => { throw new TypeError('Failed to fetch'); };
    expect(await readSecretConnection(8_000)).toBeNull();
  } finally {
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

test('a signed-out connection read is read again, and any other answer without the server\'s judgement is judged by the window\'s address, since an older server hands the read to OpenCode', async () => {
  const realFetch = globalThis.fetch;
  let answer = () => json(200, '{}');
  globalThis.fetch = Object.assign(async () => answer(), realFetch);
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    const read: Array<[number, boolean | null]> = [];
    for (const [status, body] of [[401, '{"error":"sign in"}'], [403, '{"error":"forbidden"}'], [500, 'Internal Server Error'], [502, 'Bad Gateway'], [503, '{"error":"proxy"}']] as const) {
      answer = () => json(status, body);
      read.push([status, (await readSecretConnection(8_000))?.canSendValues ?? null]);
    }
    expect(read).toEqual([[401, null], [403, true], [500, true], [502, true], [503, true]]);
    configureRuntimeUrlResolver({ apiBaseUrl: 'http://192.168.1.36:3631' });
    answer = () => json(502, 'Bad Gateway');
    expect((await readSecretConnection(8_000))?.canSendValues).toBe(false);
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });

    answer = () => new Response('<!doctype html><title>OpenCode</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    expect((await readSecretConnection(8_000))?.canSendValues).toBe(true);
    configureRuntimeUrlResolver({ apiBaseUrl: 'http://192.168.1.36:3631' });
    expect((await readSecretConnection(8_000))?.canSendValues).toBe(false);
  } finally {
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

test('a connection read the server never answers ends after eight seconds as no answer, so the card reads again', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => new Promise<Response>(() => undefined), realFetch);
  jest.useFakeTimers();
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    let settled = false;
    const read = readSecretConnection(8_000).finally(() => {
      settled = true;
    });
    jest.advanceTimersByTime(7_999);
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    expect(settled).toBe(false);
    jest.advanceTimersByTime(1);
    expect(await read).toBeNull();
  } finally {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

test('a connection read and a card read wait as long as they are given: an answer after 10 seconds counts within 16', async () => {
  const realFetch = globalThis.fetch;
  let respond: (response: Response) => void = () => undefined;
  globalThis.fetch = Object.assign(async () => new Promise<Response>((resolve) => {
    respond = resolve;
  }), realFetch);
  jest.useFakeTimers();
  const settle = async () => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  };
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    const connection = readSecretConnection(16_000);
    await settle();
    jest.advanceTimersByTime(10_000);
    await settle();
    respond(json(200, JSON.stringify({ canSendValues: false })));
    expect((await connection)?.canSendValues).toBe(false);

    for (const where of ['/home/me/app', MACHINE_DIRECTORY]) {
      const read = readSecretCard({ sessionId: 'ses_1', callId: 'call_1' }, where, 16_000);
      await settle();
      jest.advanceTimersByTime(10_000);
      await settle();
      respond(json(200, JSON.stringify(where === MACHINE_DIRECTORY ? { card } : card)));
      expect(await read).toEqual({ kind: 'card', card });
    }
  } finally {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

test('a card read the server never answers ends at its deadline with no answer, on a machine too, so the card reads again', async () => {
  const realFetch = globalThis.fetch;
  let aborted = 0;
  globalThis.fetch = Object.assign(async (_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      aborted += 1;
      reject(new DOMException('aborted', 'AbortError'));
    });
  }), realFetch);
  jest.useFakeTimers();
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    for (const where of ['/home/me/app', MACHINE_DIRECTORY]) {
      let settled = false;
      const read = readSecretCard({ sessionId: 'ses_1', callId: 'call_1' }, where, 8_000).then(() => 'answered', () => 'no answer').finally(() => {
        settled = true;
      });
      jest.advanceTimersByTime(7_999);
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
      expect(settled).toBe(false);
      jest.advanceTimersByTime(1);
      expect(await read).toBe('no answer');
    }
    expect(aborted).toBe(2);
  } finally {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

test('a typed value leaves only on the connection the server allowed it on, and a decline, a confirmation or a Forget leaves on any', async () => {
  const sent: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    sent.push(new URL(input instanceof Request ? input.url : String(input)).pathname);
    return json(200, JSON.stringify(card));
  }, realFetch);
  const call = { sessionId: 'ses_1', callId: 'call_1' };
  const confirmed = { ...call, values: {}, remember: [], save: [], saveGlobally: [], saved: ['API_TOKEN'] };
  const refused = { canSendValues: false, route: () => true };
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'http://192.168.1.36:3631' });
    await expect(answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, MACHINE_DIRECTORY, refused)).rejects.toThrow('plain HTTP');
    await expect(answerSecretRequest({ ...confirmed, values: { API_TOKEN: 'fixture-not-a-secret' }, saved: [] }, '/home/me/app', refused)).rejects.toThrow('plain HTTP');
    await expect(answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, '/home/me/app', null)).rejects.toThrow('plain HTTP');
    await expect(answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, MACHINE_DIRECTORY, { canSendValues: true, route: () => false })).rejects.toThrow('server changed');
    expect(sent).toEqual([]);

    await answerSecretRequest({ ...call, declined: true }, MACHINE_DIRECTORY, refused);
    await answerSecretRequest(confirmed, '/home/me/app', null);
    await forgetSavedSecret({ ...call, env: 'API_TOKEN' }, MACHINE_DIRECTORY);
    await answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, MACHINE_DIRECTORY, { canSendValues: true, route: () => true });
    expect(sent).toEqual([
      '/api/openchamber/nodes/a1b2c3d4e5f6/secret/answer',
      '/api/openchamber/secret/answer',
      '/api/openchamber/nodes/a1b2c3d4e5f6/secret/forget-saved',
      '/api/openchamber/nodes/a1b2c3d4e5f6/secret/answer',
    ]);
  } finally {
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

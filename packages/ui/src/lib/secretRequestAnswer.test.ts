import { expect, jest, test } from 'bun:test';

import { configureRuntimeUrlResolver, setRuntimeUrlResolver } from './runtime-url';
import { answerSecretRequest, forgetSavedSecret, readSecretCard, readSecretCardAnswer, readSecretConnection, rememberedRefusal, secretRoute } from './secretRequestAnswer';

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
  expect(await readSecretCardAnswer(json(403, JSON.stringify({ error: 'plain HTTP', code: 'insecure_connection' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false });
  expect(await readSecretCardAnswer(json(403, JSON.stringify({ error: 'policy', code: 'enterprise_mode' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false });
  expect(await readSecretCardAnswer(json(409, JSON.stringify({ error: 'update', code: 'needs_update' })), true)).toEqual({ kind: 'machine-only', needsUpdate: true });
  expect(await readSecretCardAnswer(json(403, JSON.stringify({ error: 'through another hub', code: 'no_transit' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false });
});

test('a machine card read that fails is no answer and is read again: an unreachable machine, a signed-out window, a server error or a network failure never bring the machine-only note', async () => {
  for (const [status, body] of [[502, '{"error":"unreachable","code":"machine_unreachable"}'], [401, '{"error":"sign in"}'], [502, '{"error":"the machine failed","code":"machine_refused"}'], [500, 'Internal Server Error'], [503, '{"error":"proxy"}']] as const) {
    expect(await readSecretCardAnswer(json(status, body), true)).toBeNull();
  }

  const realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => { throw new TypeError('Failed to fetch'); }, realFetch);
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    expect(await readSecretCard({ sessionId: 'ses_1', callId: 'call_1' }, MACHINE_DIRECTORY, 8_000).catch(() => null)).toBeNull();
  } finally {
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

test('a hub older than these routes shows the machine-only note on its 404 instead of reading forever, and a 403 or 409 brings the note on its status alone', async () => {
  expect(await readSecretCardAnswer(json(404, JSON.stringify({ error: 'Not Found' })), true)).toEqual({ kind: 'machine-only', needsUpdate: false });
  expect(await readSecretCardAnswer(new Response('Cannot GET /api/openchamber/nodes/a1b2c3d4e5f6/secret/fields', { status: 404, headers: { 'content-type': 'text/html' } }), true)).toEqual({ kind: 'machine-only', needsUpdate: false });
  expect(await readSecretCardAnswer(new Response('<!doctype html><title>Forbidden</title>', { status: 403, headers: { 'content-type': 'text/html' } }), true)).toEqual({ kind: 'machine-only', needsUpdate: false });
  expect(await readSecretCardAnswer(json(409, '{}'), true)).toEqual({ kind: 'machine-only', needsUpdate: false });
});

const breaksOff = (status: number) => new Response(new ReadableStream({
  start(controller) {
    controller.enqueue(new TextEncoder().encode('{"card":'));
    controller.error(new TypeError('The network connection was lost.'));
  },
}), { status, headers: { 'content-type': 'application/json' } });

test('a machine card read is no answer, read again, unless the hub sends its reply, a 403, a 404 or a 409: any other status, a 204, a body that is not its reply or one that breaks off never bring the machine-only note', async () => {
  const read: Array<[string, unknown]> = [];
  const replies: Array<[string, () => Response]> = [
    ['400', () => json(400, JSON.stringify({ error: 'Name the session and the call' }))],
    ['425', () => json(425, JSON.stringify({ error: 'too early' }))],
    ['413', () => json(413, JSON.stringify({ error: 'too large' }))],
    ['204', () => new Response(null, { status: 204 })],
    ['200 html', () => new Response('<!doctype html><title>OpenCode</title>', { status: 200, headers: { 'content-type': 'text/html' } })],
    ['200 another reply', () => json(200, JSON.stringify({ sessions: {} }))],
    ['200 broken', () => breaksOff(200)],
    ['404 broken', () => breaksOff(404)],
  ];
  for (const [label, reply] of replies) read.push([label, await readSecretCardAnswer(reply(), true)]);
  expect(read).toEqual(replies.map(([label]) => [label, null]));
  expect(await readSecretCardAnswer(breaksOff(200), false)).toBeNull();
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

test('a connection read that fails or whose body breaks off is no answer, and only a 404 or an answer without the server\'s verdict, an older server handing the read to OpenCode, is judged by the window\'s address', async () => {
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
    expect(read).toEqual([[401, null], [403, null], [500, null], [502, null], [503, null]]);

    answer = () => json(404, JSON.stringify({ error: 'Not Found' }));
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: true, judged: false });
    answer = () => new Response('<!doctype html><title>OpenCode</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: true, judged: false });
    answer = () => breaksOff(200);
    expect(await readSecretConnection(8_000)).toBeNull();
    answer = () => json(200, JSON.stringify({ canSendValues: false }));
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, judged: true });
    configureRuntimeUrlResolver({ apiBaseUrl: 'http://192.168.1.36:3631' });
    answer = () => new Response('<!doctype html><title>OpenCode</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, judged: false });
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

test('an answer or a Forget whose body never finishes gives up at the write deadline and is aborted, so the card gets its buttons back', async () => {
  const realFetch = globalThis.fetch;
  const signals: AbortSignal[] = [];
  let status = 403;
  globalThis.fetch = Object.assign(async (_url: string | URL | Request, init?: RequestInit) => {
    if (init?.signal) signals.push(init.signal);
    return new Response(new ReadableStream({ start: () => undefined }), { status, headers: { 'content-type': 'application/json' } });
  }, realFetch);
  jest.useFakeTimers();
  const settle = async () => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  };
  const call = { sessionId: 'ses_1', callId: 'call_1' };
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    const writes = [
      () => answerSecretRequest({ ...call, declined: true }, '/home/me/app', null),
      () => answerSecretRequest({ ...call, declined: true }, MACHINE_DIRECTORY, null),
      () => {
        status = 200;
        return forgetSavedSecret({ ...call, env: 'API_TOKEN' }, '/home/me/app');
      },
    ];
    for (const write of writes) {
      let ended: string | null = null;
      void write().then(() => {
        ended = 'answered';
      }, () => {
        ended = 'no answer';
      });
      await settle();
      jest.advanceTimersByTime(63_999);
      await settle();
      expect(ended).toBeNull();
      jest.advanceTimersByTime(1);
      await settle();
      expect(ended).toBe('no answer');
    }
    expect(signals.length).toBe(3);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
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
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    sent.push(path);
    return json(200, JSON.stringify(path.endsWith('/forget-saved') ? card : { status: 'submitted' }));
  }, realFetch);
  const call = { sessionId: 'ses_1', callId: 'call_1' };
  const confirmed = { ...call, values: {}, remember: [], save: [], saveGlobally: [], saved: ['API_TOKEN'] };
  const refused = { canSendValues: false, route: () => true, judged: true };
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'http://192.168.1.36:3631' });
    await expect(answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, MACHINE_DIRECTORY, refused)).rejects.toThrow('plain HTTP');
    await expect(answerSecretRequest({ ...confirmed, values: { API_TOKEN: 'fixture-not-a-secret' }, saved: [] }, '/home/me/app', refused)).rejects.toThrow('plain HTTP');
    await expect(answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, '/home/me/app', null)).rejects.toThrow('plain HTTP');
    await expect(answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, MACHINE_DIRECTORY, { canSendValues: true, route: () => false, judged: true })).rejects.toThrow('server changed');
    expect(sent).toEqual([]);

    await answerSecretRequest({ ...call, declined: true }, MACHINE_DIRECTORY, refused);
    await answerSecretRequest(confirmed, '/home/me/app', null);
    await forgetSavedSecret({ ...call, env: 'API_TOKEN' }, MACHINE_DIRECTORY);
    await answerSecretRequest({ ...call, value: 'fixture-not-a-secret' }, MACHINE_DIRECTORY, { canSendValues: true, route: () => true, judged: true });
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

test('once the server refuses a typed value on a route, by its verdict or by refusing the value itself, no later answer without its verdict lets one through there; only its own allow does, a route the window comes back to keeps what it said, and another route starts over', async () => {
  const realFetch = globalThis.fetch;
  const posts: unknown[] = [];
  const html = () => new Response('<!doctype html><title>OpenCode</title>', { status: 200, headers: { 'content-type': 'text/html' } });
  const notFound = () => json(404, JSON.stringify({ error: 'Not Found' }));
  let connectionReply: () => Response = notFound;
  let answerReply = () => json(403, JSON.stringify({ error: 'This connection is plain HTTP', code: 'insecure_connection' }));
  globalThis.fetch = Object.assign(async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes('/secret/connection')) return connectionReply();
    posts.push(JSON.parse(String(init?.body)));
    return answerReply();
  }, realFetch);
  const typed = { sessionId: 'ses_1', callId: 'call_1', value: 'fixture-not-a-secret' };
  const declined = { sessionId: 'ses_1', callId: 'call_1', declined: true as const };
  const refusedOnce = async (where: string) => {
    const byAddress = await readSecretConnection(8_000);
    expect(byAddress).toMatchObject({ canSendValues: true, judged: false });
    expect(rememberedRefusal()).toBeNull();
    await expect(answerSecretRequest(typed, where, byAddress)).rejects.toThrow('This connection is plain HTTP');
    expect(rememberedRefusal()).toMatchObject({ canSendValues: false, judged: true });
    await expect(answerSecretRequest(typed, where, byAddress)).rejects.toThrow('plain HTTP from another computer');
  };
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://machine-hub.example.com' });
    await refusedOnce(MACHINE_DIRECTORY);
    const hub = configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    await refusedOnce('/home/me/app');
    expect(posts.length).toBe(2);

    const read: unknown[] = [];
    for (const reply of [notFound, html, () => json(200, '{}')]) {
      connectionReply = reply;
      read.push(await readSecretConnection(8_000));
    }
    expect(read).toMatchObject([{ canSendValues: false, judged: true }, { canSendValues: false, judged: true }, { canSendValues: false, judged: true }]);
    connectionReply = () => {
      throw new TypeError('Failed to fetch');
    };
    expect(await readSecretConnection(8_000)).toBeNull();
    expect(rememberedRefusal()).toMatchObject({ canSendValues: false });

    answerReply = () => json(200, JSON.stringify({ status: 'saved' }));
    await answerSecretRequest(declined, '/home/me/app', null);
    expect(posts.at(-1)).toEqual(declined);

    connectionReply = () => json(200, JSON.stringify({ canSendValues: true }));
    const allowed = await readSecretConnection(8_000);
    expect(allowed).toMatchObject({ canSendValues: true, judged: true });
    expect(rememberedRefusal()).toBeNull();
    await answerSecretRequest(typed, '/home/me/app', allowed);
    expect(posts.at(-1)).toEqual(typed);

    connectionReply = () => json(200, JSON.stringify({ canSendValues: false }));
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, judged: true });
    connectionReply = html;
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, judged: true });

    configureRuntimeUrlResolver({ apiBaseUrl: 'https://other-hub.example.com' });
    expect(rememberedRefusal()).toBeNull();
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: true, judged: false });

    setRuntimeUrlResolver(hub);
    expect(rememberedRefusal()).toMatchObject({ canSendValues: false });
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, judged: true });
  } finally {
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

test('an answer counts as given only when the server replies with what it sends for one; a page, a body that is not that reply, an empty 204 or a body cut off is a failure, so the card keeps its buttons', async () => {
  const realFetch = globalThis.fetch;
  let reply: () => Response = () => json(200, JSON.stringify({ status: 'declined' }));
  globalThis.fetch = Object.assign(async () => reply(), realFetch);
  const declined = { sessionId: 'ses_1', callId: 'call_1', declined: true as const };
  const failures: Array<[string, () => Response]> = [
    ['200 page', () => new Response('<!doctype html><title>OpenCode</title>', { status: 200, headers: { 'content-type': 'text/html' } })],
    ['200 malformed', () => json(200, '{"status":')],
    ['200 another reply', () => json(200, JSON.stringify({ ok: true }))],
    ['200 unknown status', () => json(200, JSON.stringify({ status: 'error' }))],
    ['204', () => new Response(null, { status: 204 })],
    ['200 broken', () => breaksOff(200)],
  ];
  try {
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://hub.example.com' });
    for (const where of ['/home/me/app', MACHINE_DIRECTORY]) {
      const outcome: Array<[string, string]> = [];
      for (const [label, failing] of failures) {
        reply = failing;
        outcome.push([label, await answerSecretRequest(declined, where, null).then(() => 'given', () => 'failed')]);
      }
      expect(outcome).toEqual(failures.map(([label]) => [label, 'failed']));
      for (const status of ['saved', 'declined', 'submitted']) {
        reply = () => json(200, JSON.stringify({ status }));
        expect(await answerSecretRequest(declined, where, null).then(() => 'given', () => 'failed')).toBe('given');
      }
    }
  } finally {
    globalThis.fetch = realFetch;
    configureRuntimeUrlResolver({});
  }
});

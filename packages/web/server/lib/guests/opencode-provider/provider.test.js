import { afterEach, describe, expect, test } from 'bun:test';
import http from 'node:http';
import { once } from 'node:events';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';

import { OpenCode } from '@opencode/client';
import { GUEST_REQUEST_RESPONSE_MAX } from '@openchamber/sdk';

import { createGuestOpenCodeProvider } from './index.js';

const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const listen = async (handler) => {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return `http://127.0.0.1:${server.address().port}`;
};

const fixture = async (handler, beforeLookup = async () => {}) => {
  const requests = [];
  const source = await listen(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    requests.push({ method: req.method, path: req.url, headers: req.headers, body: text });
    if (handler) return handler(req, res);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: { id: 'ses_test' } }));
  });
  let selected = source;
  let guest = { service: { provides: ['opencode'] }, capabilityGrants: ['service', 'opencode'] };
  const provider = createGuestOpenCodeProvider({
    currentGuest: async (guestId) => {
      await beforeLookup(guestId);
      return guest;
    },
    buildOpenCodeUrl: (path) => `${selected}${path}`,
    getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic host-secret' }),
  });
  cleanups.push(() => provider.stop());
  const env = await provider.environmentFor({ guestId: 'reader', token: 'service-token' });
  const headers = { Authorization: 'Bearer service-token' };
  return { provider, requests, baseUrl: env.OPENCHAMBER_OPENCODE_URL, headers,
    client: OpenCode.make({ baseUrl: env.OPENCHAMBER_OPENCODE_URL, headers }),
    select: (value) => { selected = value; },
    withdraw: () => { guest = { ...guest, capabilityGrants: ['service'] }; },
  };
};

/** Resolves on the headers with the body unread, so delivery stays pending on the provider's side. */
const openUnread = (f, path, headers = f.headers) => new Promise((resolve, reject) => {
  http.get(`${f.baseUrl}${path}`, { headers, agent: false }, resolve).once('error', reject);
});

const fullBody = Buffer.alloc(GUEST_REQUEST_RESPONSE_MAX, 0x61);

/**
 * The system's socket buffers can take a whole unread answer, which ends its delivery. Holding the
 * access check before a chunk keeps the read open instead, whatever the size of those buffers.
 */
const pausableFixture = async (handler) => {
  const paused = new Map();
  const pause = (guestId) => paused.set(guestId, { waiting: Promise.withResolvers(), resumed: Promise.withResolvers() });
  const resume = (guestId) => {
    paused.get(guestId).resumed.resolve();
    paused.delete(guestId);
  };
  const f = await fixture((req, res) => handler(req, res, pause), async (guestId) => {
    await nextTurn();
    paused.get(guestId)?.waiting.resolve();
    await paused.get(guestId)?.resumed.promise;
  });
  const openPaused = async (guestId) => {
    await f.provider.environmentFor({ guestId, token: guestId });
    const response = await openUnread(f, '/api/session/ses_full/message', { Authorization: `Bearer ${guestId}` });
    pause(guestId);
    return { response, resume: () => resume(guestId) };
  };
  const waitsInCheck = async (guestId) => {
    while (!paused.has(guestId)) await nextTurn();
    await paused.get(guestId).waiting.promise;
  };
  return { ...f, openPaused, resume, waitsInCheck };
};

const drain = async (response) => {
  let bytes = 0;
  try {
    for await (const chunk of response) bytes += chunk.length;
    return { bytes, complete: response.complete };
  } catch {
    return { bytes, complete: false };
  }
};

describe('host-selected OpenCode provider', () => {
  test('uses the standard client for listed reads with one upstream call each', async () => {
    const f = await fixture();
    expect(await f.client.session.get({ sessionID: 'ses_test' })).toEqual({ id: 'ses_test' });
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0].headers.authorization).toBe('Basic host-secret');
    for (const path of ['/api/session?parentID=ses_test', '/api/session/active', '/api/session/ses_test/message?limit=5', '/api/session/ses_test/message/msg_test', '/api/project']) {
      expect((await fetch(`${f.baseUrl}${path}`, { headers: f.headers })).status).toBe(200);
    }
    expect(f.requests.map((request) => request.path).slice(1)).toEqual(['/api/session?parentID=ses_test', '/api/session/active', '/api/session/ses_test/message?limit=5', '/api/session/ses_test/message/msg_test', '/api/project']);
  });

  test('passes on nothing of the caller but what it accepts', async () => {
    const f = await fixture();
    await fetch(`${f.baseUrl}/api/session`, { headers: { ...f.headers, accept: 'application/json', cookie: 'a=b', 'x-opencode-directory': '%2Ftmp', 'x-http-method-override': 'DELETE' } });
    expect(f.requests[0].headers.accept).toBe('application/json');
    for (const name of ['cookie', 'x-opencode-directory', 'x-http-method-override']) expect(f.requests[0].headers[name]).toBeUndefined();
  });

  test('refuses every write, every unlisted route and every path it cannot read, with no upstream call', async () => {
    const f = await fixture();
    const raw = (method, path) => new Promise((resolve, reject) => {
      const { port } = new URL(f.baseUrl);
      http.request({ port, method, path, headers: f.headers }, (response) => { response.resume(); resolve(response.statusCode); }).once('error', reject).end();
    });
    for (const [method, path] of [
      ['POST', '/api/session'],
      ['DELETE', '/api/session/ses_test'],
      ['PATCH', '/api/session/ses_test'],
      ['POST', '/api/session/ses_test/prompt'],
      ['POST', '/api/session/ses_test/interrupt'],
      ['PATCH', '/api/config'],
      ['PATCH', '/api/experimental/config?revision=7'],
      ['POST', '/api/rpc/another-plugin/new-method'],
      ['POST', '/api/credential'],
      ['POST', '/api/integration/openai/connect/key'],
      ['HEAD', '/api/session'],
      ['GET', '/api/rpc/another-plugin/new-method'],
      ['GET', '/api/credential'],
      ['GET', '/api//%63redential;ignored'],
      ['GET', '/api/config'],
      ['GET', '/api/info'],
      ['GET', '/api/agent'],
      ['GET', '/api/fs/list'],
      ['GET', '/api/session/ses_test/diff'],
      ['GET', '/api/session/stats'],
      ['GET', '/api/experimental/session/stats'],
      ['GET', '/api/some/future/route'],
      ['GET', '/health'],
      ['GET', '/api/../health'],
      ['GET', '/api/session/../credential'],
      ['GET', '/api/session/ses_test/../../credential'],
      ['GET', '/api/session/ses_test%2F..%2F..%2Fcredential'],
      ['GET', '/api/session\\active'],
      ['GET', 'http://example.com/api/session'],
    ]) {
      expect(await raw(method, path), `${method} ${path}`).toBe(403);
    }
    expect(f.requests).toEqual([]);
  });

  test('refuses a caller with no live token or from a browser', async () => {
    const f = await fixture();
    expect((await fetch(`${f.baseUrl}/api/session`)).status).toBe(403);
    expect((await fetch(`${f.baseUrl}/api/session`, { headers: { ...f.headers, origin: 'https://example.com' } })).status).toBe(403);
    expect(f.requests).toEqual([]);
  });

  test('drops a request body and sends only a GET', async () => {
    const f = await fixture();
    await new Promise((resolve, reject) => {
      const { port } = new URL(f.baseUrl);
      const body = '{"ignored":true}';
      http.request({ port, method: 'GET', path: '/api/session', headers: { ...f.headers, 'content-length': body.length } }, (response) => { response.resume(); response.once('end', resolve); })
        .once('error', reject).end(body);
    });
    expect(f.requests).toMatchObject([{ method: 'GET', body: '' }]);
  });

  test('uses the selected source for each call and never falls back after source failure', async () => {
    const f = await fixture();
    const other = await listen((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":{"id":"ses_other"}}'));
    f.select(other);
    expect(await f.client.session.get({ sessionID: 'ses_other' })).toEqual({ id: 'ses_other' });
    expect(f.requests).toEqual([]);
    const gone = http.createServer();
    gone.listen(0, '127.0.0.1');
    await once(gone, 'listening');
    const port = gone.address().port;
    await new Promise((resolve) => gone.close(resolve));
    f.select(`http://127.0.0.1:${port}`);
    expect((await fetch(`${f.baseUrl}/api/session`, { headers: f.headers })).status).toBe(502);
    expect(f.requests).toEqual([]);
  });

  test('withdrawal refuses a live service token and revocation aborts an active stream', async () => {
    let ended;
    const disconnected = new Promise((resolve) => { ended = resolve; });
    const f = await fixture((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"ready":true}\n\n');
      res.once('close', ended);
    });
    const stream = await fetch(`${f.baseUrl}/api/event`, { headers: f.headers });
    const reader = stream.body.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('ready');
    f.provider.revokeGuest('reader');
    await expect(reader.read()).rejects.toThrow();
    await disconnected;
    expect((await fetch(`${f.baseUrl}/api/event`, { headers: f.headers })).status).toBe(403);
    await f.provider.environmentFor({ guestId: 'reader', token: 'new-token' });
    f.withdraw();
    expect((await fetch(`${f.baseUrl}/api/session`, { headers: { Authorization: 'Bearer new-token' } })).status).toBe(403);
    expect(f.requests).toHaveLength(1);
  });

  test('revocation during authorization cannot dispatch a late upstream request', async () => {
    let lookupStarted;
    let finishLookup;
    const started = new Promise((resolve) => { lookupStarted = resolve; });
    const lookup = new Promise((resolve) => { finishLookup = resolve; });
    const guest = { service: { provides: ['opencode'] }, capabilityGrants: ['service', 'opencode'] };
    let first = true;
    let calls = 0;
    const source = await listen((_req, res) => { calls += 1; res.end('{}'); });
    const provider = createGuestOpenCodeProvider({
      currentGuest: async () => {
        if (first) { first = false; return guest; }
        lookupStarted();
        return lookup;
      },
      buildOpenCodeUrl: (path) => `${source}${path}`,
      getOpenCodeAuthHeaders: () => ({}),
    });
    cleanups.push(() => provider.stop());
    const env = await provider.environmentFor({ guestId: 'reader', token: 'token' });
    const request = fetch(`${env.OPENCHAMBER_OPENCODE_URL}/api/session`, { headers: { Authorization: 'Bearer token' } });
    await started;
    provider.revokeGuest('reader');
    finishLookup(guest);
    expect((await request).status).toBe(403);
    expect(calls).toBe(0);
  });

  test('a client closing its SSE stream cancels the upstream stream', async () => {
    let ended;
    const disconnected = new Promise((resolve) => { ended = resolve; });
    const f = await fixture((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {}\n\n');
      res.once('close', ended);
    });
    const response = await fetch(`${f.baseUrl}/api/event`, { headers: f.headers });
    const reader = response.body.getReader();
    await reader.read();
    await reader.cancel();
    await disconnected;
    expect(f.requests).toHaveLength(1);
  });

  test('moving to another OpenCode ends a live stream before the old one sends anything more', async () => {
    let write;
    const f = await fixture((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"ready":true}\n\n');
      write = (text) => res.write(text);
    });
    const stream = await fetch(`${f.baseUrl}/api/event`, { headers: f.headers });
    const reader = stream.body.getReader();
    await reader.read();
    f.select(await listen((_req, res) => res.end()));
    write('data: {"after":"the switch"}\n\n');
    await expect(reader.read()).rejects.toThrow();
  });

  test('losing approval ends a live stream before it delivers anything more', async () => {
    let write;
    const f = await fixture((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"ready":true}\n\n');
      write = (text) => res.write(text);
    });
    const stream = await fetch(`${f.baseUrl}/api/event`, { headers: f.headers });
    const reader = stream.body.getReader();
    await reader.read();
    write('data: {"still":"approved"}\n\n');
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('still');
    // Nothing revokes the lease here: a policy change only alters the catalog row.
    f.withdraw();
    write('data: {"after":"the withdrawal"}\n\n');
    await expect(reader.read()).rejects.toThrow();
  });

  test('keeps OpenCode error bodies and compressed bytes, and follows no redirect', async () => {
    const f = await fixture((req, res) => {
      if (req.url === '/api/session/ses_moved') return res.writeHead(302, { location: 'http://example.com/' }).end();
      if (req.url === '/api/session/ses_missing') return res.writeHead(404, { 'content-type': 'application/json' }).end('{"_tag":"SessionNotFoundError"}');
      res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' }).end(gzipSync('{"data":[]}'));
    });
    const missing = await fetch(`${f.baseUrl}/api/session/ses_missing`, { headers: f.headers });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ _tag: 'SessionNotFoundError' });
    expect(await (await fetch(`${f.baseUrl}/api/session`, { headers: f.headers })).json()).toEqual({ data: [] });
    expect((await fetch(`${f.baseUrl}/api/session/ses_moved`, { headers: f.headers })).status).toBe(502);
  });

  test('an oversized streamed event body terminates instead of becoming a truncated successful payload', async () => {
    const f = await fixture((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(Buffer.alloc(GUEST_REQUEST_RESPONSE_MAX + 1));
    });
    const response = await fetch(`${f.baseUrl}/api/event`, { headers: f.headers });
    expect(response.status).toBe(200);
    await expect(response.arrayBuffer()).rejects.toThrow();
  });

  test('a session list within the response limit keeps its body and headers as OpenCode sent them', async () => {
    const raw = '{ "data": [{"id":"ses_1","permissions":[{"action":"edit"}],"future":1,"revert":{"messageID":"msg_1","snapshot":"snap_1","files":[{"file":"a.ts","patch":"+ok"}]}}] }';
    const atLimit = raw + ' '.repeat(GUEST_REQUEST_RESPONSE_MAX - raw.length);
    const f = await fixture((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', etag: '"raw-etag"' });
      res.end(req.url === '/api/session?limit=500' ? atLimit : raw);
    });
    for (const [path, expected] of [['/api/session', raw], ['/api/session?limit=500', atLimit]]) {
      const response = await fetch(`${f.baseUrl}${path}`, { headers: f.headers });
      expect(response.status).toBe(200);
      expect(response.headers.get('etag')).toBe('"raw-etag"');
      expect(await response.text() === expected, path).toBe(true);
    }
  });

  test('sanitizes large /api/session pages whose raw upstream payload exceeds the response limit', async () => {
    const heavyPatch = '+line\n'.repeat(1_500_000);
    const sessions = Array.from({ length: 500 }, (_, index) => {
      const item = {
        id: `ses_${String(index).padStart(4, '0')}`,
        projectID: 'proj_1',
        title: `Session ${index}`,
        location: { directory: '/tmp/project' },
        time: { created: 1700000000000 + index, updated: 1700000001000 + index },
        permissions: [{ action: 'edit', resource: '*', effect: 'allow' }],
        metadata: {
          custom: true,
          openchamber: { knowledge_context_delivered: 'mg:retired', work: { state: 'done' } },
        },
      };
      if (index === 250) {
        item.revert = {
          messageID: 'msg_001',
          partID: 'prt_001',
          snapshot: 'snap_heavy',
          files: [{ file: 'package-lock.json', patch: heavyPatch, additions: 1_500_000, deletions: 0, status: 'modified' }],
        };
      }
      return item;
    });
    const rawPayload = JSON.stringify({ data: sessions, next: 'cursor_2' });
    expect(Buffer.byteLength(rawPayload)).toBeGreaterThan(GUEST_REQUEST_RESPONSE_MAX);

    const f = await fixture((req, res) => {
      if (req.url === '/api/session/ses_0250') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: sessions[250] }));
        return;
      }
      if (req.url === '/api/session?bare=1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify([sessions[250]]));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', etag: '"raw-etag"' });
      res.end(rawPayload);
    });

    const page = await fetch(`${f.baseUrl}/api/session?limit=500`, { headers: f.headers });
    expect(page.status).toBe(200);
    expect(page.headers.get('etag')).toBeNull();
    const body = await page.json();
    expect(body.next).toBe('cursor_2');
    expect(body.data).toHaveLength(500);
    expect(body.data[250]).toEqual({
      id: 'ses_0250',
      projectID: 'proj_1',
      title: 'Session 250',
      location: { directory: '/tmp/project' },
      time: { created: 1700000000250, updated: 1700000001250 },
      metadata: { custom: true, openchamber: { work: { state: 'done' } } },
      revert: { messageID: 'msg_001', partID: 'prt_001' },
    });

    const bare = await fetch(`${f.baseUrl}/api/session?bare=1`, { headers: f.headers });
    expect(bare.status).toBe(200);
    expect(await bare.json()).toEqual([body.data[250]]);

    const single = await fetch(`${f.baseUrl}/api/session/ses_0250`, { headers: f.headers });
    expect(single.status).toBe(502);
    expect((await single.json()).error.code).toBe('RESPONSE_TOO_LARGE');
  });

  test('keeps full revert and permission fields on single-session reads', async () => {
    const fullSession = {
      id: 'ses_detail',
      title: 'Detailed',
      permissions: [{ action: 'bash', resource: 'git *', effect: 'allow' }],
      revert: {
        messageID: 'msg_1',
        snapshot: 'snap_1',
        files: [{ file: 'a.ts', patch: '+ok\n', additions: 1, deletions: 0, status: 'modified' }],
      },
    };
    const f = await fixture((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: fullSession }));
    });
    const response = await fetch(`${f.baseUrl}/api/session/ses_detail`, { headers: f.headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: fullSession });
  });

  test('answers 502 RESPONSE_TOO_LARGE cleanly for oversized finite responses', async () => {
    const f = await fixture((req, res) => {
      if (req.url === '/api/session/ses_big/message?declared=1') {
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(GUEST_REQUEST_RESPONSE_MAX + 1) });
        res.flushHeaders();
        return;
      }
      if (req.url === '/api/session/ses_big/message?chunked=1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        const chunk = Buffer.alloc(1_000_000, 0x61);
        for (let i = 0; i < 9; i += 1) res.write(chunk);
        res.end();
        return;
      }
      if (req.url === '/api/session?huge-sanitized=1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'ses_1', title: 't'.repeat(GUEST_REQUEST_RESPONSE_MAX + 100) }] }));
        return;
      }
      if (req.url === '/api/session?huge-raw-declared=1') {
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(GUEST_REQUEST_RESPONSE_MAX * 8 + 1) });
        res.flushHeaders();
        return;
      }
      if (req.url === '/api/session?malformed-large=1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(Buffer.alloc(GUEST_REQUEST_RESPONSE_MAX + 1, 0x7b));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{not-json');
    });

    for (const path of [
      '/api/session/ses_big/message?declared=1',
      '/api/session/ses_big/message?chunked=1',
      '/api/session?huge-sanitized=1',
      '/api/session?huge-raw-declared=1',
      '/api/session?malformed-large=1',
    ]) {
      const response = await fetch(`${f.baseUrl}${path}`, { headers: f.headers });
      expect(response.status, path).toBe(502);
      expect((await response.json()).error.code, path).toBe('RESPONSE_TOO_LARGE');
    }

    const smallMalformed = await fetch(`${f.baseUrl}/api/session?malformed-small=1`, { headers: f.headers });
    expect(smallMalformed.status).toBe(200);
    expect(await smallMalformed.text()).toBe('{not-json');
  });

  test('revocation, approval withdrawal and OpenCode switch mid-read refuse buffered responses without leaking bytes', async () => {
    let releaseSecondChunk;
    let firstChunkSent;
    const resetGates = () => {
      const sent = new Promise((resolve) => { firstChunkSent = resolve; });
      const gate = new Promise((resolve) => { releaseSecondChunk = resolve; });
      return { sent, gate };
    };
    let gates = resetGates();
    const f = await fixture(async (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"data":[{"id":"ses_secret"');
      firstChunkSent();
      await gates.gate;
      if (!res.destroyed) res.end('}]}');
    });

    // Approval withdrawal mid-read
    const withdrawnReq = fetch(`${f.baseUrl}/api/session`, { headers: f.headers });
    await gates.sent;
    f.withdraw();
    releaseSecondChunk();
    const withdrawnRes = await withdrawnReq;
    expect(withdrawnRes.status).toBe(403);
    const withdrawnText = await withdrawnRes.text();
    expect(withdrawnText).not.toContain('ses_secret');
    expect(JSON.parse(withdrawnText).error.code).toBe('NOT_GRANTED');

    // OpenCode switch mid-read
    const switched = await fixture(async (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"data":[{"id":"ses_old_host"');
      firstChunkSent();
      await gates.gate;
      if (!res.destroyed) res.end('}]}');
    });
    gates = resetGates();
    const switchReq = fetch(`${switched.baseUrl}/api/session`, { headers: switched.headers });
    await gates.sent;
    switched.select(await listen((_req, res) => res.end('{"data":[]}')));
    releaseSecondChunk();
    const switchRes = await switchReq;
    expect(switchRes.status).toBe(502);
    expect(await switchRes.text()).not.toContain('ses_old_host');

    // Explicit lease revocation mid-read
    const revoked = await fixture(async (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"data":[{"id":"ses_revoked"');
      firstChunkSent();
      await gates.gate;
      if (!res.destroyed) res.end('}]}');
    });
    gates = resetGates();
    const revokeReq = fetch(`${revoked.baseUrl}/api/session`, { headers: revoked.headers });
    await gates.sent;
    revoked.provider.revokeGuest('reader');
    releaseSecondChunk();
    const revokeRes = await revokeReq;
    expect(revokeRes.status).toBe(403);
    expect(await revokeRes.text()).not.toContain('ses_revoked');
  });

  test('losing access or the selected OpenCode cuts off a buffered answer the service has not read yet', async () => {
    const body = Buffer.alloc(GUEST_REQUEST_RESPONSE_MAX, 0x61);
    const other = await listen((_req, res) => res.end('{}'));
    for (const [name, change] of [
      ['withdrawal', (f) => f.withdraw()],
      ['switch', (f) => f.select(other)],
      ['revocation', (f) => f.provider.revokeGuest('reader')],
    ]) {
      const f = await fixture((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(body));
      const response = await openUnread(f, '/api/session/ses_big/message');
      expect(response.statusCode, name).toBe(200);
      change(f);
      const received = await drain(response);
      expect(received.complete, name).toBe(false);
      expect(received.bytes, name).toBeLessThan(body.length);
    }
  });

  test('refuses finite reads over the shared buffer allowance and gives the room back', async () => {
    const f = await pausableFixture((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url === '/api/session/active') return res.end('{"data":{}}');
      if (req.url === '/api/session/ses_big') return res.end(Buffer.alloc(GUEST_REQUEST_RESPONSE_MAX + 1));
      if (req.url === '/api/session/ses_cut') return res.write(fullBody.subarray(1), () => res.socket.destroy());
      res.end(fullBody);
    });
    const fill = async () => {
      const open = [];
      for (let index = 0; index < 16; index += 1) open.push(await f.openPaused(`reader-${index}`));
      expect(open.map(({ response }) => response.statusCode)).toEqual(Array(16).fill(200));
      const refused = await fetch(`${f.baseUrl}/api/session/active`, { headers: f.headers });
      expect(refused.status).toBe(503);
      expect((await refused.json()).error.code).toBe('TOO_MANY_READS');
      return open;
    };
    const cancel = ({ response, resume }) => {
      response.destroy();
      resume();
    };

    // Failed reads hold nothing afterwards, or the first fill would not fit.
    for (const path of ['/api/session/ses_big', '/api/session/ses_cut']) {
      expect((await fetch(`${f.baseUrl}${path}`, { headers: f.headers })).status).toBe(502);
    }
    const [cancelled, ...rest] = await fill();
    cancel(cancelled);
    for (const { response, resume } of rest) {
      resume();
      expect(await drain(response)).toEqual({ bytes: fullBody.length, complete: true });
    }
    expect((await fetch(`${f.baseUrl}/api/session/active`, { headers: f.headers })).status).toBe(200);

    for (const read of await fill()) cancel(read);
  });

  test('keeps the share of a revoked read while its access check still holds the buffer', async () => {
    const f = await pausableFixture((req, res, pause) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url !== '/api/session/ses_held') return res.end(fullBody);
      pause('revoked');
      res.write('a');
    });
    for (let index = 0; index < 15; index += 1) await f.openPaused(`reader-${index}`);
    const fullRead = async () => {
      const response = await fetch(`${f.baseUrl}/api/session/ses_full`, { headers: f.headers });
      await response.arrayBuffer();
      return response.status;
    };

    await f.provider.environmentFor({ guestId: 'revoked', token: 'revoked' });
    const revoked = fetch(`${f.baseUrl}/api/session/ses_held`, { headers: { Authorization: 'Bearer revoked' } });
    await f.waitsInCheck('revoked');
    f.provider.revokeGuest('revoked');
    expect((await revoked).status).toBe(403);
    expect(await fullRead()).toBe(503);

    f.resume('revoked');
    while (await fullRead() !== 200) await nextTurn();
  });

  test('answers 502 when upstream disconnects mid-body instead of returning truncated JSON', async () => {
    const f = await fixture((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': '10000' });
      res.write('{"data":[{"id":"ses_partial"');
      res.socket.destroy();
    });
    const response = await fetch(`${f.baseUrl}/api/session`, { headers: f.headers });
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe('OPENCODE_UNAVAILABLE');
  });
});

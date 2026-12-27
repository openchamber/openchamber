import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';

import { createKnownChunks, splitBody as splitOnHost } from './body-chunks.js';
import { decodeReusedBody, encodeChunkHashes, splitBody as splitOnClient } from '../../../../ui/src/lib/relay/body-chunks.ts';
import { createResponseStore } from '../../../../ui/src/lib/relay/response-store.ts';
import { createRelayTunnelClient } from '../../../../ui/src/lib/relay/tunnel-client.ts';
import { wrapWithoutCompact } from './response-reuse.test-support.js';
import { startRelayFixture } from './relay-fixture.test-support.js';

const record = (index, title = `Session ${index}`) => ({ id: `ses_${createHash('sha256').update(String(index)).digest('hex')}`, title, cost: index / 7, time: { created: 1_700_000_000 + index * 977 } });
const page = (records) => JSON.stringify({ data: records });
const etagOf = (body) => `W/"${createHash('sha1').update(body).digest('base64url')}"`;

const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const startServer = async (routes, { onUpgrade } = {}) => {
  const requests = [];
  const wire = { bytes: 0, socket: null };
  const relay = await startRelayFixture((req, res) => {
    requests.push({ method: req.method, url: req.url, headers: req.headers });
    routes(req, res);
  }, {
    onUpgrade,
    onClient: (socket) => {
      wire.socket = socket;
      const send = socket.send.bind(socket);
      socket.send = (data, ...rest) => { wire.bytes += data.length; return send(data, ...rest); };
    },
  });
  cleanups.push(relay.close);
  return { relay, requests, wire };
};

const connect = (relay, options = {}) => {
  const { relayUrl, serverId, hostEncPubJwk } = relay.route;
  const client = createRelayTunnelClient({ relayUrl, serverId, hostEncPubJwk, reconnectBaseDelayMs: 20, responseStore: createResponseStore('fixture'), ...options });
  cleanups.push(() => client.close());
  return client;
};

const sendJson = (req, res, body, headers = {}) => {
  const etag = etagOf(body);
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag });
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', etag, ...headers });
  res.end(body);
};

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));
const until = async (check) => {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('condition was not met');
    await nextTurn();
  }
};

const trackedStore = () => {
  const store = createResponseStore('fixture');
  const saves = [];
  return {
    saves,
    store: { ...store, save: (body) => { const saved = store.save(body); saves.push(saved); return saved; } },
  };
};

const stored = async (store) => {
  await until(() => store.sameRoute('/api/session').length > 0);
};

describe('chunked bodies', () => {
  test('client and host cut the same bytes into the same chunks', async () => {
    const body = new TextEncoder().encode(page(Array.from({ length: 900 }, (_, index) => record(index))));
    expect(await splitOnClient(body)).toEqual(splitOnHost(body));
  });

  test('a list with changed, moved, added and removed records rebuilds byte for byte', async () => {
    const before = Array.from({ length: 900 }, (_, index) => record(index));
    const edits = [
      (records) => records.map((entry, index) => (index === 400 ? record(400, 'Renamed — перейменовано') : entry)),
      (records) => [records[700], ...records.slice(0, 700), ...records.slice(701)],
      (records) => [record(5000), ...records],
      (records) => records.slice(3),
      (records) => records.slice(0, 1),
      () => [],
      (records) => [...records, ...records],
    ];
    const base = new TextEncoder().encode(page(before));
    const { ends, hashes } = await splitOnClient(base);
    for (const edit of edits) {
      const next = new TextEncoder().encode(page(edit(before)));
      const known = createKnownChunks();
      known.add(encodeChunkHashes(hashes));
      const encoded = known.encode(next);
      if (next.length < 4096) {
        expect(encoded).toBeNull();
        continue;
      }
      expect(encoded.length).toBeLessThan(next.length / 5);
      const decoded = await decodeReusedBody(encoded, async (first, count) => (
        Array.from({ length: count }, (_, offset) => base.subarray(ends[first + offset - 1] ?? 0, ends[first + offset]))
      ));
      expect(Buffer.from(decoded).equals(Buffer.from(next))).toBe(true);
    }
  });

  test('a body rebuilt from the wrong chunk is refused', async () => {
    const base = new TextEncoder().encode(page(Array.from({ length: 300 }, (_, index) => record(index))));
    const { hashes } = await splitOnClient(base);
    const known = createKnownChunks();
    known.add(encodeChunkHashes(hashes));
    const encoded = known.encode(base);
    await expect(decodeReusedBody(encoded, async () => [base.subarray(0, 100)])).rejects.toThrow('does not match');
    await expect(decodeReusedBody(encoded.subarray(0, 33), async () => [base])).rejects.toThrow('truncated');
  });
});

describe('repeated reads through the tunnel', () => {
  test('an unchanged response is confirmed by the server and not sent again', async () => {
    const body = page(Array.from({ length: 400 }, (_, index) => record(index)));
    const { relay, requests, wire } = await startServer((req, res) => sendJson(req, res, body, { 'x-openchamber-file-type': 'list' }));
    const store = createResponseStore('fixture');
    const client = connect(relay, { responseStore: store });
    expect(await (await client.fetch('/api/session')).text()).toBe(body);
    await stored(store);
    const before = wire.bytes;
    const again = await client.fetch('/api/session');
    expect(again.status).toBe(200);
    expect(again.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(again.headers.get('x-openchamber-file-type')).toBe('list');
    expect(await again.text()).toBe(body);
    expect(wire.bytes - before).toBeLessThan(400);
    expect(requests).toHaveLength(2);
  });

  test('a changed list costs only what changed, on the next page too', async () => {
    let records = Array.from({ length: 600 }, (_, index) => record(index));
    const { relay, wire } = await startServer((req, res) => sendJson(req, res, page(records)));
    const store = createResponseStore('fixture');
    const client = connect(relay, { responseStore: store });
    await (await client.fetch('/api/session?cursor=a')).text();
    const full = wire.bytes;
    await stored(store);
    records = [record(9000), ...records.slice(0, -1)];
    const before = wire.bytes;
    const next = await client.fetch('/api/session?cursor=b');
    expect(next.headers.get('x-openchamber-tunnel-reuse')).toBeNull();
    expect(await next.text()).toBe(page(records));
    expect(wire.bytes - before).toBeLessThan(full / 6);
  });

  test('after a dropped connection the held responses still count', async () => {
    let records = Array.from({ length: 600 }, (_, index) => record(index));
    const { relay, wire } = await startServer((req, res) => sendJson(req, res, page(records)));
    const store = createResponseStore('fixture');
    const client = connect(relay, { responseStore: store });
    await (await client.fetch('/api/session')).text();
    const full = wire.bytes;
    await stored(store);
    const dropped = wire.socket;
    dropped.terminate();
    await until(() => client.getStatus().state !== 'connected');
    records = records.slice(1);
    const before = wire.bytes;
    expect(await (await client.fetch('/api/session')).text()).toBe(page(records));
    expect(wire.socket).not.toBe(dropped);
    expect(wire.bytes - before).toBeLessThan(full / 6);
  });

  test('a response the client no longer holds is fetched whole', async () => {
    let records = Array.from({ length: 600 }, (_, index) => record(index));
    const { relay, requests } = await startServer((req, res) => sendJson(req, res, page(records)));
    const store = createResponseStore('fixture');
    const client = connect(relay, { responseStore: { ...store, find: store.find, read: async () => null } });
    await (await client.fetch('/api/session')).text();
    await stored(store);
    expect(await (await client.fetch('/api/session')).text()).toBe(page(records));
    await stored(store);
    records = records.slice(1);
    expect(await (await client.fetch('/api/session')).text()).toBe(page(records));
    expect(requests).toHaveLength(5);
  });

  test('no-store, failed and non-JSON responses are never kept', async () => {
    const body = page(Array.from({ length: 100 }, (_, index) => record(index)));
    const { relay, requests } = await startServer((req, res) => {
      if (req.url === '/api/private') return sendJson(req, res, body, { 'cache-control': 'no-store' });
      if (req.url === '/api/text') return sendJson(req, res, body, { 'content-type': 'text/plain' });
      res.writeHead(500, { 'content-type': 'application/json', etag: '"x"' });
      res.end(body);
    });
    const { store, saves } = trackedStore();
    const client = connect(relay, { responseStore: store });
    for (const path of ['/api/private', '/api/text', '/api/broken']) {
      for (let round = 0; round < 2; round += 1) {
        expect(await (await client.fetch(path)).text()).toBe(body);
        await nextTurn();
      }
    }
    expect(saves).toHaveLength(0);
    expect(requests).toHaveLength(6);
    expect(requests.some(({ headers }) => headers['if-none-match'])).toBe(false);
  });

  test('folders do not share a response, and a caller with its own validator gets the 304', async () => {
    const { relay, requests } = await startServer((req, res) => sendJson(req, res, JSON.stringify({ directory: req.headers['x-opencode-directory'], pad: 'x'.repeat(2000) })));
    const { store, saves } = trackedStore();
    const client = connect(relay, { responseStore: store });
    const read = async (directory) => (await client.fetch('/api/config', { headers: { 'x-opencode-directory': directory } })).json();
    for (const directory of ['/a', '/b', '/a', '/b']) {
      expect((await read(directory)).directory).toBe(directory);
      await until(() => saves.length >= Math.min(2, requests.length));
      await Promise.all(saves);
    }
    expect(saves).toHaveLength(2);
    const etag = requests.at(-1).headers['if-none-match'];
    expect(etag).toBeTruthy();
    const own = await client.fetch('/api/config', { headers: { 'x-opencode-directory': '/b', 'if-none-match': etag } });
    expect(own.status).toBe(304);
  });

  test('the server sees every header of a request whose head was shortened', async () => {
    const { relay, requests } = await startServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
    const client = connect(relay);
    for (const [directory, body] of [['/a'], ['/b'], ['/a', '{"n":1}'], ['/a']]) {
      await (await client.fetch('/api/x', { method: body ? 'POST' : 'GET', body, headers: { authorization: 'Bearer t', 'x-opencode-directory': directory } })).text();
    }
    expect(requests.map(({ method, headers }) => [method, headers.authorization, headers['x-opencode-directory']])).toEqual([
      ['GET', 'Bearer t', '/a'], ['GET', 'Bearer t', '/b'], ['POST', 'Bearer t', '/a'], ['GET', 'Bearer t', '/a'],
    ]);
  });
});

describe('older peers', () => {
  const browserHeaders = { 'content-security-policy': "frame-ancestors 'self'", 'access-control-allow-origin': '*' };

  test('a client without the capability gets whole responses with every header', async () => {
    const body = page(Array.from({ length: 200 }, (_, index) => record(index)));
    const { relay, requests } = await startServer((req, res) => sendJson(req, res, body, browserHeaders));
    const client = connect(relay, { compact: false });
    for (let round = 0; round < 2; round += 1) {
      const response = await client.fetch('/api/session');
      expect(await response.text()).toBe(body);
      expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    }
    expect(requests.some(({ headers }) => headers['if-none-match'])).toBe(false);
  });

  test('a host without the capability still confirms unchanged responses', async () => {
    const body = page(Array.from({ length: 200 }, (_, index) => record(index)));
    const { relay, wire } = await startServer((req, res) => sendJson(req, res, body, browserHeaders));
    const store = createResponseStore('fixture');
    const { relayUrl, serverId, hostEncPubJwk } = relay.route;
    const client = createRelayTunnelClient({ relayUrl, serverId, hostEncPubJwk, responseStore: store, createWireSocket: (url) => wrapWithoutCompact(url) });
    cleanups.push(() => client.close());
    const first = await client.fetch('/api/session');
    expect(first.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    expect(await first.text()).toBe(body);
    await stored(store);
    const before = wire.bytes;
    expect(await (await client.fetch('/api/session')).text()).toBe(body);
    expect(wire.bytes - before).toBeLessThan(600);
  });
});

describe('event streams', () => {
  const events = Array.from({ length: 200 }, (_, index) => JSON.stringify({ type: 'event', payload: { id: `evt_${index}`, type: 'session.text.delta', data: { sessionID: 'ses_1', text: `слово ${index} ` } } }));

  test('SSE arrives event by event for a fraction of the bytes', async () => {
    let push;
    const { relay, wire } = await startServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.flushHeaders();
      push = (text) => res.write(text);
    });
    const client = connect(relay);
    const reader = (await client.fetch('/api/event', { headers: { accept: 'text/event-stream' } })).body.getReader();
    await until(() => push);
    const before = wire.bytes;
    let plain = 0;
    const decoder = new TextDecoder();
    for (const event of events) {
      const block = `data: ${event}\n\n`;
      plain += Buffer.byteLength(block);
      push(block);
      let received = '';
      while (received.length < block.length) received += decoder.decode((await reader.read()).value, { stream: true });
      expect(received).toBe(block);
    }
    expect(wire.bytes - before).toBeLessThan(plain * 0.6);
    await reader.cancel();
  });

  test('WebSocket events keep order and content, and other sockets stay as they are', async () => {
    const upstream = new WebSocketServer({ noServer: true });
    cleanups.push(() => upstream.close());
    const paths = [];
    const { relay } = await startServer((req, res) => res.end(), {
      onUpgrade: (req, socket, head) => upstream.handleUpgrade(req, socket, head, (ws) => {
        paths.push(req.url);
        for (const event of events) ws.send(event);
        ws.send(Buffer.from([1, 2, 3]), { binary: true });
        ws.send('x'.repeat(200_000));
      }),
    });
    const client = connect(relay);
    for (const path of ['/api/global/event/ws', '/api/terminal/ws']) {
      const received = [];
      const socket = client.openWebSocket(path);
      socket.onmessage = ({ data }) => received.push(data);
      await until(() => received.length === events.length + 2);
      expect(received.slice(0, events.length)).toEqual(events);
      expect([...new Uint8Array(received[events.length])]).toEqual([1, 2, 3]);
      expect(received.at(-1)).toBe('x'.repeat(200_000));
      socket.close();
    }
    expect(paths).toEqual(['/api/global/event/ws', '/api/terminal/ws']);
  });
});

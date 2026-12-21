import { once } from 'node:events';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { startRelayFixture } from '../../relay/relay-fixture.test-support.js';
import { readAnswerText } from '../transport.js';
import { createRelayTunnels, relayAllowedByPolicy } from './relay.js';

const opened = [];
afterEach(() => {
  vi.useRealTimers();
  for (const close of opened.splice(0)) close();
});

describe('relay route', () => {
  it('streams a request body up and an event stream down through the real tunnel host, on one tunnel per machine', async () => {
    let releaseStream = () => undefined;
    let streamClosed;
    const seen = [];
    const fixture = await startRelayFixture((req, res) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body: Buffer.concat(chunks).toString() });
        if (req.url === '/api/event') {
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.write('data: one\n\n');
          releaseStream = () => res.end('data: two\n\n');
          streamClosed = once(res, 'close');
          return;
        }
        res.writeHead(201, { 'content-type': 'text/plain', 'set-cookie': 'a=1; Path=/' }).end('stored');
      });
    });
    const tunnels = createRelayTunnels({ appVersion: '9.9.9', platform: 'test-hub' });
    opened.push(() => tunnels.close(), () => fixture.close());
    const connection = tunnels.connection(fixture.route);

    const stored = await connection.request({
      method: 'PUT',
      path: '/api/fs/write?path=a.txt',
      headers: { authorization: 'Bearer oc_client_hub', host: 'ignored', 'x-list': ['a', 'b'] },
      body: Readable.from([Buffer.from('first '), Buffer.from('second')]),
    });
    expect(stored.status).toBe(201);
    expect(stored.headers['set-cookie']).toEqual(['a=1; Path=/']);
    expect(await readAnswerText(stored.body)).toBe('stored');
    expect(seen[0]).toEqual({ method: 'PUT', url: '/api/fs/write?path=a.txt', authorization: 'Bearer oc_client_hub', body: 'first second' });

    const events = await connection.request({ path: '/api/event', headers: { authorization: 'Bearer oc_client_hub' } });
    expect(events.headers['content-type']).toBe('text/event-stream');
    const [first] = await once(events.body, 'data');
    expect(first.toString()).toBe('data: one\n\n');
    const rest = readAnswerText(events.body);
    releaseStream();
    expect(await rest).toBe('data: two\n\n');

    const deadline = new AbortController();
    const interrupted = await connection.request({ path: '/api/event', signal: deadline.signal });
    await once(interrupted.body, 'data');
    const interruptedText = readAnswerText(interrupted.body);
    deadline.abort();
    await expect(interruptedText).rejects.toMatchObject({ name: 'AbortError' });
    await streamClosed;

    expect(fixture.clientUrls).toHaveLength(1);
    expect(fixture.clientUrls[0].searchParams.get('serverId')).toBe('fixture');
  });

  it('answers node_unreachable at once when the relay cannot be reached', async () => {
    const tunnels = createRelayTunnels({ appVersion: '9.9.9', platform: 'test-hub' });
    opened.push(() => tunnels.close());
    const route = { kind: 'relay', relayUrl: 'ws://127.0.0.1:9/ws', serverId: 'nobody', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } };
    await expect(tunnels.connection(route).request({ path: '/health', timeoutMs: 2_000 })).rejects.toMatchObject({ code: 'node_unreachable' });
  });
});

const fakeClient = () => {
  const listeners = new Set();
  return {
    fetch: vi.fn(async () => new Response('ok')),
    getStatus: () => ({ state: 'connected' }),
    subscribeStatus: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit: (status) => {
      for (const listener of listeners) listener(status);
    },
    retry: vi.fn(),
    close: vi.fn(),
  };
};

const route = { kind: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'srv', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } };

describe('relay tunnel lifetime', () => {
  it('keeps the tunnel while an answer is open and retires it five minutes after the last use', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const clients = [];
    const tunnels = createRelayTunnels({ appVersion: '1', platform: 'test', createClient: () => {
      const client = fakeClient();
      clients.push(client);
      return client;
    } });
    const connection = tunnels.connection(route);
    const answer = await connection.request({ path: '/api/event' });
    vi.advanceTimersByTime(10 * 60_000);
    expect(clients[0].close).not.toHaveBeenCalled();
    answer.body.resume();
    await once(answer.body, 'close');
    vi.advanceTimersByTime(5 * 60_000 - 1);
    expect(clients[0].close).not.toHaveBeenCalled();
    const second = await connection.request({ path: '/health' });
    second.body.resume();
    await once(second.body, 'close');
    vi.advanceTimersByTime(5 * 60_000 - 1);
    expect(clients[0].close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(clients[0].close).toHaveBeenCalledTimes(1);
    expect(clients).toHaveLength(1);
  });

  it('holds a refused tunnel for a minute before it dials again, unless asked', async () => {
    let now = 0;
    const clients = [];
    const tunnels = createRelayTunnels({ appVersion: '1', platform: 'test', now: () => now, createClient: () => {
      const client = fakeClient();
      clients.push(client);
      return client;
    } });
    const connection = tunnels.connection(route);
    (await connection.request({ path: '/health' })).body.resume();
    clients[0].emit({ state: 'error', terminal: true, closeCode: 4029 });
    now = 59_000;
    (await connection.request({ path: '/health' })).body.resume();
    expect(clients[0].retry).not.toHaveBeenCalled();
    now = 60_000;
    (await connection.request({ path: '/health' })).body.resume();
    expect(clients[0].retry).toHaveBeenCalledTimes(1);
    clients[0].emit({ state: 'error', terminal: true, closeCode: 4010 });
    tunnels.wake(route);
    expect(clients[0].retry).toHaveBeenCalledTimes(2);
    tunnels.close();
    expect(clients[0].close).toHaveBeenCalledTimes(1);
  });
});

const stalledClient = () => {
  const client = fakeClient();
  client.cancelled = vi.fn();
  client.fetch = vi.fn(async () => new Response(new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array([1])), cancel: client.cancelled })));
  return client;
};

describe('relay request deadline', () => {
  it('fails a timed answer whose body stalls, aborts its substream and frees the tunnel, and leaves an untimed stream open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const clients = [];
    const tunnels = createRelayTunnels({ appVersion: '1', platform: 'test', createClient: () => {
      const client = stalledClient();
      clients.push(client);
      return client;
    } });
    const connection = tunnels.connection(route);
    const events = await connection.request({ path: '/api/event' });
    events.body.on('data', () => undefined);
    const deadline = new AbortController();
    const status = await connection.request({ path: '/api/openchamber/node/status', signal: deadline.signal });
    const text = readAnswerText(status.body);
    const statusClosed = once(status.body, 'close').catch(() => undefined);
    deadline.abort();
    await expect(text).rejects.toMatchObject({ code: 'ABORT_ERR' });
    await statusClosed;
    expect(clients[0].cancelled).toHaveBeenCalledTimes(1);
    expect(events.body.destroyed).toBe(false);
    const eventsClosed = once(events.body, 'close');
    events.body.destroy();
    await eventsClosed;
    vi.advanceTimersByTime(5 * 60_000);
    expect(clients[0].close).toHaveBeenCalledTimes(1);
  });
});

describe('relay policy', () => {
  it('opens no tunnel to a relay the policy refuses, retires one it refuses later, and refuses the dial on reconnect', async () => {
    let allowed = true;
    const created = [];
    const tunnels = createRelayTunnels({ appVersion: '1', platform: 'test', allowsRelay: () => allowed, createClient: (options) => {
      const client = fakeClient();
      created.push({ options, client });
      return client;
    } });
    const connection = tunnels.connection(route);
    (await connection.request({ path: '/health' })).body.resume();
    allowed = false;
    expect(() => created[0].options.createWireSocket('wss://relay.example/ws')).toThrow();
    await expect(connection.request({ path: '/health' })).rejects.toMatchObject({ code: 'relay_not_allowed' });
    expect(created[0].client.close).toHaveBeenCalledTimes(1);
    expect(created).toHaveLength(1);
    expect(tunnels.allows(route)).toBe(false);
  });

  it('allows any relay outside enterprise mode and only the pinned one inside it', () => {
    expect(relayAllowedByPolicy('wss://relay.example/ws')).toBe(true);
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    try {
      expect(relayAllowedByPolicy('wss://relay.example/ws')).toBe(false);
      vi.stubEnv('OPENCHAMBER_RELAY_URL', 'wss://relay.acme.example/ws');
      expect(relayAllowedByPolicy('wss://relay.acme.example/ws')).toBe(true);
      expect(relayAllowedByPolicy('wss://relay.example/ws')).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});


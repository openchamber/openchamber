import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { createDirectDevTunnel } from './direct-dev-tunnel.mjs';

const EDGE = 'https://edge.example/instance';
const TARGET = `${EDGE}/api/dev-tunnel?port=5173`;
const host = { id: 'host-a', url: EDGE, apiUrl: EDGE, serverId: 'server-a' };
const appSession = { id: 'app-session' };
const frame = { parent: null };

const makeSender = () => {
  const sender = new EventEmitter();
  sender.id = 7;
  sender.session = appSession;
  return sender;
};

const setup = (overrides = {}) => {
  const record = { generation: 0, session: { id: 'isolated-session' } };
  const sockets = [];
  const opened = [];
  const closed = [];
  let verified = true;
  class FakeSocket {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.binaryType = '';
      this.sent = [];
      this.closed = null;
      sockets.push(this);
    }
    send(data) { this.sent.push(data); }
    close(code, reason) {
      this.closed = { code, reason };
      this.onclose?.({ code: code ?? 1005, reason: reason ?? '' });
    }
    open() { this.onopen?.(); }
    message(data) { this.onmessage?.({ data }); }
    error() { this.onerror?.(); }
    serverClose() { this.onclose?.({ code: 1001, reason: 'going away' }); }
  }
  const sender = makeSender();
  const tunnels = createDirectDevTunnel({
    openTunnel: async (options) => {
      opened.push(options);
      return { localPort: 40000 + opened.length, reused: false, close: () => closed.push(options) };
    },
    hostForUrl: (url) => {
      try {
        const target = new URL(url);
        return target.origin === 'https://edge.example' && target.pathname.startsWith('/instance') ? host : null;
      } catch {
        return null;
      }
    },
    recordFor: () => record,
    checkIdentity: async () => { verified = true; return { status: 'verified' }; },
    isVerified: () => verified,
    isTrustedSender: () => true,
    WebSocketClass: FakeSocket,
    appSession,
    log: { warn: () => {} },
    ...overrides,
  });
  const request = (extra = {}) => ({ sender, frame, runtimeKey: 'host:host-a', baseUrl: EDGE, port: 5173, upstream: 'host', ...extra });
  const dial = (target = TARGET) => {
    const messages = [];
    const handlers = {
      opened: 0,
      errors: [],
      closes: 0,
      open: () => { handlers.opened += 1; },
      data: (chunk) => messages.push(chunk),
      error: (error) => handlers.errors.push(error.message),
      close: () => { handlers.closes += 1; },
    };
    const upstream = opened.at(-1).dial(target)(handlers);
    return { handlers, messages, upstream };
  };
  return { closed, dial, opened, record, request, sender, setVerified: (value) => { verified = value; }, sockets, tunnels };
};

test('a URL that matches no opted-in saved host keeps the ordinary path', async () => {
  const { opened, request, tunnels } = setup({ hostForUrl: () => null });
  assert.equal(await tunnels.open(request()), null);
  assert.equal(opened.length, 0);
});

test('a foreign session, child frame or untrusted window is refused before any listener', async () => {
  const { opened, request, tunnels } = setup();
  assert.deepEqual(await tunnels.open(request({ sender: { id: 9, session: {} } })), { active: true, error: 'untrusted-sender' });
  assert.deepEqual(await tunnels.open(request({ frame: { parent: { url: 'https://app.example/' } } })), { active: true, error: 'untrusted-sender' });
  assert.deepEqual(await tunnels.open(request({ frame: null })), { active: true, error: 'untrusted-sender' });
  assert.equal(opened.length, 0);
});

test('a runtime that names another host is refused', async () => {
  const { opened, request, tunnels } = setup();
  assert.deepEqual(await tunnels.open(request({ runtimeKey: 'host:host-b' })), { active: true, error: 'runtime-mismatch' });
  assert.equal(opened.length, 0);
});

test('a base URL outside the saved prefix is refused by the route check', async () => {
  const { opened, request, tunnels } = setup({
    hostForUrl: (url) => (new URL(url).origin === 'https://edge.example' ? host : null),
  });
  assert.deepEqual(await tunnels.open(request({ baseUrl: 'https://edge.example/other' })), { active: true, error: 'route-not-allowed' });
  assert.equal(opened.length, 0);
});

test('identity mismatch or a missing login refuses before any listener', async () => {
  const { opened, request, tunnels } = setup({
    isVerified: () => false,
    checkIdentity: async () => ({ status: 'identity-mismatch' }),
  });
  assert.deepEqual(await tunnels.open(request()), { active: true, hostId: 'host-a', error: 'identity-mismatch' });
  assert.equal(opened.length, 0);
});

test('the dial carries bytes over the saved session and mirrors open, message and close', async () => {
  const { dial, opened, record, request, sockets, tunnels } = setup();
  const result = await tunnels.open(request());
  assert.equal(result.active, true);
  assert.equal(result.localPort, 40001);
  assert.equal(result.reused, false);
  assert.equal(result.url, 'http://openchamber-preview.localhost:40001/');
  assert.equal(opened[0].baseUrl, EDGE);
  assert.equal(opened[0].port, 5173);

  const { handlers, messages, upstream } = dial();
  assert.equal(sockets.length, 1);
  const socket = sockets[0];
  assert.equal(socket.url, TARGET);
  assert.deepEqual(Object.keys(socket.options).sort(), ['session', 'useSessionCookies']);
  assert.equal(socket.options.session, record.session);
  assert.equal(socket.options.useSessionCookies, true);
  assert.equal(socket.binaryType, 'nodebuffer');

  socket.open();
  socket.message('hello');
  socket.message(Buffer.from([1, 2, 3]));
  socket.message(new Uint8Array([4, 5]).buffer);
  assert.equal(handlers.opened, 1);
  assert.deepEqual(messages, [Buffer.from('hello'), Buffer.from([1, 2, 3]), Buffer.from([4, 5])]);

  assert.equal(upstream.send(Buffer.from('out')), null);
  assert.deepEqual(socket.sent, [Buffer.from('out')]);
  upstream.pause();
  upstream.resume();
  upstream.close();
  assert.equal(socket.closed.code, 1000);
  assert.equal(handlers.closes, 0);

  const remote = dial();
  sockets.at(-1).open();
  sockets.at(-1).serverClose();
  assert.equal(remote.handlers.closes, 1);
});

test('a generation change refuses a pending dial and retirement closes a live tunnel', async () => {
  const { closed, dial, opened, record, request, sockets, tunnels } = setup();
  const first = await tunnels.open(request());
  assert.equal(first.reused, false);

  record.generation += 1;
  tunnels.retireHost('host-a');
  assert.equal(closed.length, 1);

  const stale = dial();
  assert.equal(sockets.length, 0);
  assert.match(stale.handlers.errors[0], /retired/);

  const second = await tunnels.open(request());
  assert.equal(second.reused, false);
  assert.equal(opened.length, 2);
  const live = dial();
  sockets.at(-1).open();
  assert.equal(live.handlers.opened, 1);
  tunnels.retireHost('host-a');
  assert.equal(closed.length, 2);
});

test('a pending open is closed when its host is retired', async () => {
  let resolveOpen;
  const closed = [];
  const { request, tunnels } = setup({
    openTunnel: (options) => new Promise((resolve) => {
      resolveOpen = () => resolve({ localPort: 5000, reused: false, close: () => closed.push(options) });
    }),
  });
  const pending = tunnels.open(request());
  tunnels.retireHost('host-a');
  resolveOpen();
  assert.deepEqual(await pending, { active: true, hostId: 'host-a', error: 'retired' });
  assert.equal(closed.length, 1);
});

test('sender destruction and a runtime switch retire only that sender\'s tunnels', async () => {
  const { closed, request, sender, tunnels } = setup();
  await tunnels.open(request());
  tunnels.retireForRuntime(sender.id, 'host:host-a');
  assert.equal(closed.length, 0);
  tunnels.retireForRuntime(sender.id, 'host:host-b');
  assert.equal(closed.length, 1);

  await tunnels.open(request());
  sender.emit('destroyed');
  assert.equal(closed.length, 2);
});

test('a repeated open reuses the tunnel only for the same sender and generation', async () => {
  const { opened, record, request, tunnels } = setup();
  const first = await tunnels.open(request());
  const second = await tunnels.open(request());
  assert.equal(second.localPort, first.localPort);
  assert.equal(second.reused, true);
  assert.equal(opened.length, 1);

  record.generation += 1;
  const third = await tunnels.open(request());
  assert.equal(third.reused, false);
  assert.equal(third.localPort, 40002);
});

test('a second open while the first is pending waits for its listener', async () => {
  let resolveOpen;
  const { request, tunnels } = setup({
    openTunnel: () => new Promise((resolve) => {
      resolveOpen = () => resolve({ localPort: 5000, reused: false, close: () => {} });
    }),
  });
  const first = tunnels.open(request());
  const second = tunnels.open(request());
  resolveOpen();
  assert.equal((await first).localPort, 5000);
  const answer = await second;
  assert.equal(answer.localPort, 5000);
  assert.equal(answer.reused, true);
});

test('closeAll retires every tunnel and refuses later opens', async () => {
  const { closed, request, tunnels } = setup();
  await tunnels.open(request());
  tunnels.closeAll();
  assert.equal(closed.length, 1);
  assert.deepEqual(await tunnels.open(request()), { active: true, error: 'unavailable' });
});

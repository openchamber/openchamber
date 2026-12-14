import assert from 'node:assert/strict';
import test from 'node:test';

import { createDirectSessionSockets, handleDirectSocketEvent } from './direct-session-socket.mjs';

const EDGE = 'https://edge.example/instance';
const host = { id: 'host-a', url: EDGE, apiUrl: EDGE, serverId: 'server-a' };
const appSession = { id: 'app-session' };
const frame = { parent: null };
const sender = { id: 7, session: appSession };
const window = { id: 1 };
const flush = () => new Promise((resolve) => setImmediate(resolve));

const createFakeSocketClass = () => {
  const instances = [];
  class FakeSocket {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.readyState = 0;
      this.protocol = '';
      this.sent = [];
      this.closed = null;
      instances.push(this);
    }
    send(data) {
      this.sent.push(data);
    }
    close(code, reason) {
      this.closed = { code, reason };
      this.readyState = 3;
      this.onclose?.({ code: code ?? 1005, reason: reason ?? '' });
    }
    open(protocol = '') {
      this.readyState = 1;
      this.protocol = protocol;
      this.onopen?.();
    }
    message(data) {
      this.onmessage?.({ data });
    }
    error() {
      this.onerror?.();
    }
    serverClose(code, reason) {
      this.readyState = 3;
      this.onclose?.({ code, reason });
    }
  }
  return { FakeSocket, instances };
};

const setup = (overrides = {}) => {
  const events = [];
  const record = { generation: 0, session: { fetch: async () => ({}) } };
  const { FakeSocket, instances } = createFakeSocketClass();
  let verified = false;
  const sockets = createDirectSessionSockets({
    createWebSocket: (url, options) => new FakeSocket(url, options),
    emitToWindow: (target, event, detail) => events.push({ target, event, detail }),
    isTrustedSender: () => true,
    appSession,
    hostForUrl: (url) => {
      try {
        const target = new URL(url);
        return target.origin === 'https://edge.example' && target.pathname.startsWith('/instance') ? host : null;
      } catch {
        return null;
      }
    },
    hostIdOf: (entry) => entry.id,
    runtimeHostIdOf: (key) => (key.startsWith('host:') ? key.slice('host:'.length) : null),
    recordFor: () => record,
    checkIdentity: async () => {
      verified = true;
      return { status: 'verified' };
    },
    isVerified: () => verified,
    defer: (callback) => void callback(),
    ...overrides,
  });
  const opened = (url = `${EDGE}/api/terminal/ws?directory=%2Frepo`, extra = {}) => sockets.open({
    window, sender, frame, runtimeKey: 'host:host-a', url, protocols: ['pty'], ...extra,
  });
  return { events, instances, opened, record, sockets };
};

test('an opted-in socket dials through the host session and mirrors every event', async () => {
  const { events, instances, opened } = setup();
  const answer = opened();
  assert.equal(answer.active, true);
  assert.match(answer.socketId, /^\d+$/);
  await flush();

  const socket = instances.at(-1);
  assert.ok(socket);
  assert.equal(socket.url, `${EDGE}/api/terminal/ws?directory=%2Frepo`);
  assert.ok(socket.options.session.fetch instanceof Function);
  assert.equal(socket.options.useSessionCookies, true);
  assert.deepEqual(socket.options.protocols, ['pty']);

  socket.open('pty');
  socket.message('hello');
  socket.message(new Uint8Array([1, 2, 3]));
  socket.serverClose(1001, 'going away');

  const details = events.map((entry) => entry.detail);
  assert.deepEqual(details.map((detail) => detail.type), ['open', 'message', 'message', 'close']);
  assert.equal(details[0].protocol, 'pty');
  assert.equal(details[1].data, 'hello');
  assert.deepEqual(new Uint8Array(details[2].data), new Uint8Array([1, 2, 3]));
  assert.equal(details[3].code, 1001);
  assert.equal(details[3].reason, 'going away');
  assert.equal(JSON.stringify(details).includes('cookie'), false);
  assert.equal(JSON.stringify(details).includes('secret'), false);
});

test('ordinary, wrong-host, wrong-runtime, disallowed and foreign-frame requests refuse without dialing', async () => {
  const { instances, opened, sockets } = setup();

  const ordinary = sockets.open({
    window, sender, frame, runtimeKey: 'host:host-a', url: 'https://other.example/instance/api/event/ws',
  });
  assert.deepEqual(ordinary, { active: false });

  assert.deepEqual(opened(undefined, { runtimeKey: 'host:host-b' }), { active: true, error: 'runtime-mismatch' });
  assert.deepEqual(opened(`${EDGE}/api/config`), { active: true, error: 'route-not-allowed' });
  assert.deepEqual(opened(undefined, { frame: { parent: { url: 'https://app.example/' } } }), { active: true, error: 'untrusted-sender' });
  assert.deepEqual(opened(undefined, { sender: { id: 9, session: {} } }), { active: true, error: 'untrusted-sender' });

  await flush();
  assert.equal(instances.length, 0);
});

test('a generation change retires a pending socket before it dials', async () => {
  let settleIdentity;
  const { events, instances, opened, record, sockets } = setup({
    checkIdentity: () => new Promise((resolve) => {
      settleIdentity = resolve;
    }),
  });
  const answer = opened();
  assert.equal(answer.active, true);
  await Promise.resolve();

  record.generation += 1;
  sockets.retireHost('host-a');
  settleIdentity({ status: 'verified' });
  await flush();

  assert.equal(instances.length, 0);
  assert.deepEqual(events.map((entry) => entry.detail.type), ['close']);
  assert.equal(events[0].detail.code, 1001);
});

test('retirement and sender destruction close established sockets', async () => {
  const { events, instances, opened, sockets } = setup();
  opened();
  await flush();
  const first = instances.at(-1);
  first.open();
  sockets.retireHost('host-a');
  assert.equal(first.closed.code, 1000);
  assert.equal(events.at(-1).detail.code, 1001);

  opened();
  await flush();
  const second = instances.at(-1);
  second.open();
  sockets.retireSender(7);
  assert.equal(second.closed.code, 1000);
  assert.equal(events.at(-1).detail.code, 1001);
});

test('frames and close requests stay with the sender and socket that opened them', async () => {
  const { instances, opened, sockets } = setup();
  const answer = opened();
  await flush();
  const socket = instances.at(-1);
  socket.open();

  assert.equal(sockets.send({ senderId: 8, socketId: answer.socketId, data: 'stolen' }), false);
  assert.equal(sockets.close({ senderId: 8, socketId: answer.socketId }), false);
  assert.equal(sockets.send({ senderId: 7, socketId: answer.socketId, data: 'hello' }), true);
  assert.equal(sockets.send({ senderId: 7, socketId: answer.socketId, data: new Uint8Array([4, 5]) }), true);
  assert.deepEqual(socket.sent[0], 'hello');
  assert.deepEqual(socket.sent[1], new Uint8Array([4, 5]));
});

test('the sync event maps only a trusted main frame and gates control actions', () => {
  const calls = [];
  const sessions = {
    openSocket: (input) => {
      calls.push(input);
      return { active: true, socketId: '1' };
    },
    sendSocket: (input) => calls.push(input),
    closeSocket: (input) => calls.push(input),
  };
  const event = { sender, senderFrame: frame, returnValue: null };
  handleDirectSocketEvent({
    event,
    args: { action: 'open', url: `${EDGE}/api/event/ws`, protocols: ['x'] },
    sessions,
    windowForSender: () => window,
    watchSender: () => calls.push({ watched: sender.id }),
    isTrustedAppWindow: () => true,
  });
  assert.deepEqual(event.returnValue, { active: true, socketId: '1' });
  assert.deepEqual(calls[0], { watched: 7 });
  assert.equal(calls[1].window, window);
  assert.equal(calls[1].sender, sender);
  assert.equal(calls[1].frame, frame);
  assert.equal(calls[1].runtimeKey, '');
  assert.equal(calls[1].url, `${EDGE}/api/event/ws`);
  assert.deepEqual(calls[1].protocols, ['x']);

  handleDirectSocketEvent({ event, args: { action: 'send', socketId: '1', data: 'x' }, sessions, isTrustedAppWindow: () => true });
  handleDirectSocketEvent({ event, args: { action: 'close', socketId: '1', code: 1000 }, sessions, isTrustedAppWindow: () => true });
  assert.deepEqual(calls.slice(2), [
    { senderId: 7, socketId: '1', data: 'x' },
    { senderId: 7, socketId: '1', code: 1000, reason: undefined },
  ]);

  handleDirectSocketEvent({ event, args: { action: 'send', socketId: '1', data: 'no' }, sessions, isTrustedAppWindow: () => false });
  assert.equal(calls.length, 4);
});

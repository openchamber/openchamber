import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';

import { startRelayFixture } from './relay-fixture.test-support.js';
import { makeTestCert } from './test-cert.test-support.js';
import { openRelayWire } from './relay-wire.js';
import { createRelayTunnelClient } from './tunnel-client.js';

const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const tick = () => new Promise((resolve) => { setImmediate(resolve); });

const holdableWire = () => {
  const control = { holding: false, held: [] };
  control.create = (url) => {
    const inner = openRelayWire(url);
    const wire = {
      get readyState() { return inner.readyState; },
      get bufferedAmount() { return control.held.reduce((total, data) => total + data.length, 0) + (inner.bufferedAmount ?? 0); },
      send(data) {
        if (control.holding && typeof data !== 'string') control.held.push(data);
        else inner.send(data);
      },
      close: (code, reason) => inner.close(code, reason),
      terminate: () => inner.terminate(),
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    inner.onopen = () => wire.onopen?.();
    inner.onmessage = (event) => wire.onmessage?.(event);
    inner.onclose = (event) => wire.onclose?.(event);
    inner.onerror = () => wire.onerror?.();
    control.release = () => {
      control.holding = false;
      for (const data of control.held.splice(0)) inner.send(data);
    };
    return wire;
  };
  return control;
};

const certificate = makeTestCert();

const startEcho = async ({ onClient, tls } = {}) => {
  const sockets = new WebSocketServer({ noServer: true });
  const seen = { messages: 0, closed: false };
  sockets.on('connection', (ws) => {
    ws.on('message', () => { seen.messages += 1; });
    ws.on('close', () => { seen.closed = true; });
  });
  const fixture = await startRelayFixture((_req, res) => res.writeHead(404).end(), {
    onUpgrade: (req, socket, head) => sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req)),
    onClient,
    tls,
  });
  cleanups.push(() => {
    for (const ws of sockets.clients) ws.terminate();
    sockets.close();
    return fixture.close();
  });
  return { fixture, seen };
};

const openSocket = async (client) => {
  const socket = client.openWebSocket('/api/terminal/ws?oc_url_token=t');
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onclose = (event) => reject(new Error(`closed ${event.code}`));
  });
  socket.onclose = null;
  return socket;
};

describe('aborting a relay stream', () => {
  it('drops the stream\'s frames that were not encrypted yet, so the abort is not queued behind them', async () => {
    const { fixture, seen } = await startEcho();
    const wire = holdableWire();
    const client = createRelayTunnelClient({ ...fixture.route, appVersion: '9.9.9', platform: 'test-hub', createWireSocket: wire.create });
    cleanups.push(() => client.close());
    const socket = await openSocket(client);
    wire.holding = true;
    const chunk = 'x'.repeat(32 * 1024);
    for (let index = 0; index < 200; index += 1) socket.send(chunk);
    socket.abort('stalled');
    for (let index = 0; index < 50; index += 1) await tick();
    expect(wire.held.length).toBeLessThan(10);
    wire.release();
    while (!seen.closed) await tick();
    expect(seen.messages).toBeLessThan(10);
  });

  it('resets the tunnel when the abort cannot leave the wire in time', async () => {
    const { fixture } = await startEcho();
    const wire = holdableWire();
    const client = createRelayTunnelClient({ ...fixture.route, appVersion: '9.9.9', platform: 'test-hub', createWireSocket: wire.create, abortDeliveryMs: 50 });
    cleanups.push(() => client.close());
    const socket = await openSocket(client);
    wire.holding = true;
    socket.send('x'.repeat(1024));
    const reset = new Promise((resolve) => {
      client.subscribeStatus((status) => { if (status.state !== 'connected') resolve(status); });
    });
    socket.abort('stalled');
    expect((await reset).lastError).toContain('stream abort');
  });

  it('on that reset, drops the blocked relay connection at once instead of a close queued behind its data, so the relay ends the machine\'s socket without that data as soon as it reads', async () => {
    const legs = [];
    const { fixture, seen } = await startEcho({ onClient: (leg) => legs.push(leg) });
    const wires = [];
    const client = createRelayTunnelClient({ ...fixture.route, appVersion: '9.9.9', platform: 'test-hub', abortDeliveryMs: 200, createWireSocket: (url) => { const wire = openRelayWire(url); wires.push(wire); return wire; } });
    cleanups.push(() => client.close());
    const socket = await openSocket(client);
    const [leg] = legs;
    const [wire] = wires;
    leg.pause();
    const chunk = 'x'.repeat(256 * 1024);
    for (let index = 0; index < 64; index += 1) socket.send(chunk);
    while (wire.bufferedAmount === 0) await tick();
    const wireClosed = new Promise((resolve) => {
      const previous = wire.onclose;
      wire.onclose = (event) => { previous?.(event); resolve(); };
    });
    socket.abort('stalled');
    await wireClosed;
    expect(seen.closed).toBe(false);
    leg.resume();
    while (!seen.closed) await tick();
    expect(seen.messages).toBeLessThan(64);
  });

  it.skipIf(certificate === null)('over wss, the reset reaches the relay as ECONNRESET, not as a close behind the stalled data', async () => {
    const legs = [];
    const { fixture, seen } = await startEcho({ tls: certificate, onClient: (leg, req) => legs.push({ leg, raw: req.socket }) });
    const wires = [];
    const client = createRelayTunnelClient({ ...fixture.route, appVersion: '9.9.9', platform: 'test-hub', abortDeliveryMs: 200, createWireSocket: (url) => { const wire = openRelayWire(url, { ca: certificate.cert, env: {} }); wires.push(wire); return wire; } });
    cleanups.push(() => client.close());
    expect(fixture.route.relayUrl.startsWith('wss://')).toBe(true);
    const socket = await openSocket(client);
    const [{ leg, raw }] = legs;
    const [wire] = wires;
    const relaySaw = new Promise((resolve) => {
      raw.on('error', (error) => resolve(error.code));
      raw.on('end', () => resolve('FIN'));
    });
    leg.pause();
    const chunk = 'x'.repeat(256 * 1024);
    for (let index = 0; index < 64; index += 1) socket.send(chunk);
    while (wire.bufferedAmount === 0) await tick();
    socket.abort('stalled');
    while (wire.readyState !== 3) await tick();
    leg.resume();
    expect(await relaySaw).toBe('ECONNRESET');
    while (!seen.closed) await tick();
    expect(seen.messages).toBeLessThan(64);
  });

  it('still drops the channel and schedules a reconnect when force-closing the wire throws', async () => {
    const { fixture } = await startEcho();
    const wire = holdableWire();
    const client = createRelayTunnelClient({ ...fixture.route, appVersion: '9.9.9', platform: 'test-hub', abortDeliveryMs: 50, createWireSocket: (url) => {
      const created = wire.create(url);
      created.terminate = () => { throw new Error('ERR_INVALID_HANDLE_TYPE'); };
      return created;
    } });
    cleanups.push(() => client.close());
    const socket = await openSocket(client);
    wire.holding = true;
    socket.send('x'.repeat(1024));
    const reset = new Promise((resolve) => {
      client.subscribeStatus((status) => { if (status.state !== 'connected') resolve(status); });
    });
    socket.abort('stalled');
    const status = await reset;
    expect(status.state).toBe('reconnecting');
    expect(status.lastError).toContain('stream abort');
  });
});

import { EventEmitter } from 'node:events';
import http from 'node:http';

import { afterEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';

import { startRelayFixture } from '../relay/relay-fixture.test-support.js';
import { nodeKeyOf } from './paths.js';
import { createRelayTunnels } from './routes/relay.js';
import { createNodeSockets } from './sockets.js';
import { openRouteConnection } from './transport.js';
import { joinSockets } from './upstream-socket.js';

const NODE = 'a1b2c3d4e5f6';
const OTHER = '0f0f0f0f0f0f';
const HUB_TOKEN = `oc_client_${'h'.repeat(40)}`;
const key = (machinePath, nodeId = NODE) => nodeKeyOf(nodeId, machinePath);

const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

const echoSockets = (seen) => {
  const sockets = new WebSocketServer({ noServer: true, handleProtocols: (offered) => [...offered][0] ?? false });
  sockets.on('connection', (ws) => {
    ws.on('message', (data, binary) => {
      if (!binary && data.toString() === 'close-me') ws.close(4321, 'bye');
      else ws.send(data, { binary });
    });
    ws.on('close', (code) => seen.closes.push(code));
  });
  cleanups.push(() => {
    for (const ws of sockets.clients) ws.terminate();
    sockets.close();
  });
  return (req, socket, head) => {
    seen.upgrades.push({ url: req.url, authorization: req.headers.authorization, origin: req.headers.origin ?? null, host: req.headers.host });
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req));
  };
};

const startHub = async (openSocket) => {
  const sockets = createNodeSockets({
    isBlocked: () => false,
    blockedMessage: 'blocked',
    isKnown: async (nodeId) => nodeId === NODE,
    reachOf: () => 'online',
    want: () => undefined,
    openSocket: (nodeId, target) => openSocket({ ...target, headers: { authorization: `Bearer ${HUB_TOKEN}` } }),
    authorize: async () => null,
    logger: { warn: () => undefined },
  });
  const server = http.createServer((_req, res) => res.writeHead(404).end());
  server.on('upgrade', (req, socket, head) => {
    if (!sockets.upgradeHandler(req, socket, head)) socket.destroy();
  });
  const port = await listen(server);
  cleanups.push(() => new Promise((resolve) => {
    sockets.close();
    server.closeAllConnections?.();
    server.close(() => resolve());
  }));
  return port;
};

const connect = (port, path, protocols = ['openchamber-terminal']) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, protocols);
  const messages = [];
  const waiting = [];
  ws.on('message', (data, binary) => {
    const message = { data: binary ? Buffer.from(data) : data.toString(), binary };
    const next = waiting.shift();
    if (next) next(message);
    else messages.push(message);
  });
  ws.once('open', () => resolve({
    ws,
    next: () => (messages.length > 0 ? Promise.resolve(messages.shift()) : new Promise((done) => { waiting.push(done); })),
    closed: () => new Promise((done) => ws.once('close', (code, reason) => done({ code, reason: reason.toString() }))),
  }));
  ws.once('unexpected-response', (_req, res) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => reject(Object.assign(new Error('refused'), { status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') })));
  });
  ws.once('error', (error) => { if (!error.message.includes('Unexpected server response')) reject(error); });
});

const refusalOf = async (port, path) => connect(port, path).then(() => null, (error) => ({ status: error.status, code: error.body?.code }));

describe('sockets to a machine over a direct route', () => {
  const startDirect = async () => {
    const seen = { upgrades: [], closes: [] };
    const machine = http.createServer((_req, res) => res.writeHead(404).end());
    machine.on('upgrade', echoSockets(seen));
    const machinePort = await listen(machine);
    cleanups.push(() => new Promise((resolve) => { machine.closeAllConnections?.(); machine.close(() => resolve()); }));
    const connection = openRouteConnection({ kind: 'direct', url: `http://127.0.0.1:${machinePort}` }, { controlDirectory: null, relay: null });
    cleanups.push(() => connection.close());
    const hubPort = await startHub((target) => connection.openSocket(target));
    return { seen, hubPort, machinePort };
  };

  it('passes a terminal\'s messages both ways with the bearer, the dialed host as origin, the machine path and the subprotocol', async () => {
    const { seen, hubPort, machinePort } = await startDirect();
    const client = await connect(hubPort, `/api/terminal/ws?directory=${encodeURIComponent(key('/Users/me'))}&oc_url_token=user-secret`);
    expect(client.ws.protocol).toBe('openchamber-terminal');
    client.ws.send('hello');
    expect(await client.next()).toEqual({ data: 'hello', binary: false });
    client.ws.send(Buffer.from([1, 2, 3]));
    expect(await client.next()).toEqual({ data: Buffer.from([1, 2, 3]), binary: true });
    expect(seen.upgrades).toEqual([{
      url: `/api/terminal/ws?directory=${encodeURIComponent('/Users/me')}`,
      authorization: `Bearer ${HUB_TOKEN}`,
      origin: `http://127.0.0.1:${machinePort}`,
      host: `127.0.0.1:${machinePort}`,
    }]);
  });

  it('opens the dev tunnel with the bearer and no origin', async () => {
    const { seen, hubPort } = await startDirect();
    const client = await connect(hubPort, `/api/dev-tunnel?port=5173&directory=${encodeURIComponent(key('/Users/me'))}`, []);
    client.ws.send('frame');
    expect(await client.next()).toEqual({ data: 'frame', binary: false });
    expect(seen.upgrades[0]).toMatchObject({ authorization: `Bearer ${HUB_TOKEN}`, origin: null });
  });

  it('carries close codes across, in both directions', async () => {
    const { seen, hubPort } = await startDirect();
    const closing = await connect(hubPort, `/api/terminal/ws?directory=${encodeURIComponent(key('/Users/me'))}`);
    const closed = closing.closed();
    closing.ws.send('close-me');
    expect(await closed).toEqual({ code: 4321, reason: 'bye' });

    const leaving = await connect(hubPort, `/api/terminal/ws?directory=${encodeURIComponent(key('/Users/me'))}`);
    leaving.ws.send('ping');
    await leaving.next();
    leaving.ws.close(4000, 'done');
    await new Promise((resolve) => { const check = () => (seen.closes.includes(4000) ? resolve() : setImmediate(check)); check(); });
    expect(seen.closes).toContain(4000);
  });

  it('refuses a key of another machine, a mix with a space and a socket a machine does not serve, before dialing', async () => {
    const { seen, hubPort } = await startDirect();
    expect(await refusalOf(hubPort, `/api/terminal/ws?directory=${encodeURIComponent(key('/x', OTHER))}`)).toEqual({ status: 404, code: 'node_not_found' });
    expect(await refusalOf(hubPort, `/api/terminal/ws?directory=${encodeURIComponent(key('/x'))}&location[directory]=${encodeURIComponent('/spaces/a1b2c3d4e5f6/r')}`)).toEqual({ status: 400, code: 'directory_outside_node' });
    expect(await refusalOf(hubPort, `/api/event/ws?directory=${encodeURIComponent(key('/x'))}`)).toEqual({ status: 404, code: 'node_socket_unknown' });
    expect(seen.upgrades).toEqual([]);
  });
});

describe('sockets to a machine through the relay', () => {
  it('asks the machine for a URL token with the bearer and passes the terminal\'s messages through the tunnel', async () => {
    const seen = { upgrades: [], closes: [], tokens: [] };
    const fixture = await startRelayFixture((req, res) => {
      seen.tokens.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ token: 'oc_url_fromthemachine', expiresIn: 60_000 }));
    }, { onUpgrade: echoSockets(seen) });
    const tunnels = createRelayTunnels({ appVersion: '9.9.9', platform: 'test-hub' });
    cleanups.push(() => fixture.close(), () => tunnels.close());
    const connection = tunnels.connection(fixture.route);
    const hubPort = await startHub((target) => connection.openSocket(target));

    const client = await connect(hubPort, `/api/terminal/ws?directory=${encodeURIComponent(key('/srv/repo'))}`);
    client.ws.send('through the tunnel');
    expect(await client.next()).toEqual({ data: 'through the tunnel', binary: false });
    expect(seen.tokens).toEqual([{ method: 'POST', url: '/auth/url-token', authorization: `Bearer ${HUB_TOKEN}` }]);
    const upgraded = new URL(seen.upgrades[0].url, 'http://machine');
    expect(upgraded.pathname).toBe('/api/terminal/ws');
    expect(upgraded.searchParams.get('directory')).toBe('/srv/repo');
    expect(upgraded.searchParams.get('oc_url_token')).toBe('oc_url_fromthemachine');
  });
});

describe('joinSockets', () => {
  it('sends the next message only after the previous one drained, pausing the side it reads from', async () => {
    const client = Object.assign(new EventEmitter(), {
      paused: 0, resumed: 0, sent: [],
      pause() { this.paused += 1; },
      resume() { this.resumed += 1; },
      send(data, _options, callback) { this.sent.push(data); callback(); },
      close() {},
    });
    const releases = [];
    const delivered = [];
    const upstream = {
      protocol: '',
      send: (message) => new Promise((resolve) => { delivered.push(message.data); releases.push(resolve); }),
      close: () => undefined,
      onMessage: () => undefined,
      onClose: () => undefined,
      pause: () => undefined,
      resume: () => undefined,
    };
    joinSockets(client, upstream);
    for (const text of ['one', 'two', 'three']) client.emit('message', Buffer.from(text), false);
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(delivered).toEqual(['one']);
    expect(client.paused).toBe(3);
    expect(client.resumed).toBe(0);
    releases[0]();
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(delivered).toEqual(['one', 'two']);
    releases[1]();
    await new Promise((resolve) => { setImmediate(resolve); });
    releases[2]();
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(delivered).toEqual(['one', 'two', 'three']);
    expect(client.resumed).toBe(1);
  });
});

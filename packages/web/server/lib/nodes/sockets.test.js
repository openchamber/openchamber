import { EventEmitter } from 'node:events';
import http from 'node:http';
import net from 'node:net';

import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';

import { startRelayFixture } from '../relay/relay-fixture.test-support.js';
import { nodeKeyOf } from './paths.js';
import { createRelayTunnels } from './routes/relay.js';
import { createTerminalWsControlFrame, readTerminalWsControlFrame } from '../terminal/terminal-ws-protocol.js';
import { BUN_OUTDATED, NodeError } from './errors.js';
import { composeSocketAdmission, createNodeSockets } from './sockets.js';
import { createTerminalAdmission } from '../terminal/socket-upgrade.js';
import { openRouteConnection } from './transport.js';
import { createUpgradeAuthorizer } from '../upstreams/sockets.js';
import { joinSockets, openRelayUpstream } from './upstream-socket.js';

const NODE = 'a1b2c3d4e5f6';
const OTHER = '0f0f0f0f0f0f';
const HUB_TOKEN = `oc_client_${'h'.repeat(40)}`;
const key = (machinePath, nodeId = NODE) => nodeKeyOf(nodeId, machinePath);

const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

const echoSockets = (seen, { greet = null, hold = null } = {}) => {
  const sockets = new WebSocketServer({ noServer: true, handleProtocols: (offered) => [...offered][0] ?? false });
  sockets.on('connection', (ws) => {
    if (greet) ws.send(greet);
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
    const accept = () => sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req));
    if (hold) void hold.then(accept);
    else accept();
  };
};

const startHub = async (openSocket, warn = () => undefined, isOnRelay = () => false) => {
  const sockets = createNodeSockets({
    isBlocked: () => false,
    blockedMessage: 'blocked',
    isKnown: async (nodeId) => nodeId === NODE,
    reachOf: () => 'online',
    want: () => undefined,
    isOnRelay,
    openSocket: (nodeId, target) => openSocket({ ...target, headers: { authorization: `Bearer ${HUB_TOKEN}` } }),
    authorize: async () => ({ bind: () => true, release: () => undefined }),
    logger: { warn },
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

describe('a socket this Bun cannot open safely', () => {
  const sentence = 'Update Bun to 1.4.4 or later';
  const refusing = async () => {
    const lines = [];
    const port = await startHub(() => Promise.reject(new NodeError(BUN_OUTDATED, sentence)), (line) => lines.push(line));
    return { port, lines };
  };

  it('says so in the terminal and in the log, without the token', async () => {
    const { port, lines } = await refusing();
    const client = await connect(port, `/api/terminal/ws?directory=${encodeURIComponent(key('/srv'))}`);
    for (const s of ['one', 'two']) {
      client.ws.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s }));
      expect(readTerminalWsControlFrame((await client.next()).data)).toEqual({ t: 'error', v: 3, s, code: BUN_OUTDATED, message: sentence, fatal: false });
    }
    client.ws.send(createTerminalWsControlFrame({ t: 'ping', v: 3 }));
    expect(readTerminalWsControlFrame((await client.next()).data)).toEqual({ t: 'pong', v: 3 });
    expect(client.ws.readyState).toBe(WebSocket.OPEN);
    expect(lines).toEqual([`[nodes] socket to machine ${NODE} failed: ${BUN_OUTDATED}: ${sentence}`]);
  });

  it('lets the terminal connect again once the machine is on its relay route', async () => {
    let relayed = false;
    const port = await startHub(() => Promise.reject(new NodeError(BUN_OUTDATED, sentence)), undefined, () => relayed);
    const client = await connect(port, `/api/terminal/ws?directory=${encodeURIComponent(key('/srv'))}`);
    client.ws.send(createTerminalWsControlFrame({ t: 'attach', v: 3, s: 'one' }));
    expect(readTerminalWsControlFrame((await client.next()).data)).toMatchObject({ t: 'error', code: BUN_OUTDATED });
    relayed = true;
    client.ws.send(createTerminalWsControlFrame({ t: 'ping', v: 3 }));
    expect((await client.closed()).code).toBe(1012);
  });

  it('answers a preview with the sentence as its page, and anything else with nothing', async () => {
    const { port } = await refusing();
    const path = `/api/dev-tunnel?port=5173&directory=${encodeURIComponent(key('/srv'))}`;
    const page = await connect(port, path, []);
    page.ws.send(Buffer.from('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n'));
    const { data } = await page.next();
    expect(data.toString()).toMatch(/^HTTP\/1\.1 502 /);
    expect(data.toString().endsWith(`\r\n\r\n${sentence}`)).toBe(true);
    const other = await connect(port, path, []);
    other.ws.send(Buffer.from([0x16, 0x03, 0x01]));
    expect((await other.closed()).code).toBe(1011);
  });
});

describe('sockets to a machine over a direct route', () => {
  const startDirect = async (machineOptions = {}) => {
    const seen = { upgrades: [], closes: [] };
    const machine = http.createServer((_req, res) => res.writeHead(404).end());
    machine.on('upgrade', echoSockets(seen, machineOptions));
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

describe('the edges of a machine socket', () => {
  const startMachine = async (machineOptions) => {
    const seen = { upgrades: [], closes: [] };
    const machine = http.createServer((_req, res) => res.writeHead(404).end());
    machine.on('upgrade', echoSockets(seen, machineOptions));
    const machinePort = await listen(machine);
    cleanups.push(() => new Promise((resolve) => { machine.closeAllConnections?.(); machine.close(() => resolve()); }));
    const connection = openRouteConnection({ kind: 'direct', url: `http://127.0.0.1:${machinePort}` }, { controlDirectory: null, relay: null });
    cleanups.push(() => connection.close());
    return { seen, hubPort: await startHub((target) => connection.openSocket(target)) };
  };
  const until = async (check) => { while (!check()) await new Promise((resolve) => { setImmediate(resolve); }); };

  it('keeps what the machine says the moment it accepts', async () => {
    const { hubPort } = await startMachine({ greet: 'welcome' });
    const client = await connect(hubPort, `/api/terminal/ws?directory=${encodeURIComponent(key('/Users/me'))}`);
    expect(await client.next()).toEqual({ data: 'welcome', binary: false });
  });

  it('refuses a broken handshake before dialing the machine', async () => {
    const { seen, hubPort } = await startMachine({});
    const answer = await new Promise((resolve) => {
      const socket = net.connect(hubPort, '127.0.0.1', () => {
        socket.write(`GET /api/terminal/ws?directory=${encodeURIComponent(key('/Users/me'))} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: short\r\n\r\n`);
      });
      let text = '';
      socket.on('data', (chunk) => { text += chunk.toString(); });
      socket.on('close', () => resolve(text));
    });
    expect(answer).toMatch(/^HTTP\/1\.1 400/);
    expect(answer).toContain('invalid_websocket_handshake');
    expect(seen.upgrades).toEqual([]);
  });

  it('closes the machine\'s socket when the client left while the hub was dialing', async () => {
    let release;
    const hold = new Promise((resolve) => { release = resolve; });
    const { seen, hubPort } = await startMachine({ hold });
    const socket = net.connect(hubPort, '127.0.0.1', () => {
      socket.write(`GET /api/terminal/ws?directory=${encodeURIComponent(key('/Users/me'))} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
    });
    await until(() => seen.upgrades.length === 1);
    socket.destroy();
    release();
    await until(() => seen.closes.length === 1);
    expect(seen.closes).toEqual([1001]);
  });
});

describe('sockets to a machine behind the hub\'s real UI auth', () => {
  const PASSWORD = 'hub-password-for-tests';
  const sameHostOrigin = async (req) => !req.headers.origin || new URL(req.headers.origin).host === req.headers.host;
  const CLIENT_TOKEN = `oc_client_${'c'.repeat(40)}`;

  const startProtectedHub = async ({ tunnelAuthController, clients = null, hold = null, password = PASSWORD } = {}) => {
    const { createUiAuth } = await import('../ui-auth/ui-auth.js');
    const auth = createUiAuth({
      password,
      readSettingsFromDiskMigrated: async () => ({}),
      clientAuthController: clients ?? { authenticateBearerToken: async (token) => (token === CLIENT_TOKEN ? { ok: true, clientId: 'phone', sessionToken: 'phone' } : null) },
    });
    cleanups.push(() => auth.dispose());
    const seen = { upgrades: [], closes: [] };
    const machine = http.createServer((_req, res) => res.writeHead(404).end());
    machine.on('upgrade', echoSockets(seen, { hold }));
    const machinePort = await listen(machine);
    cleanups.push(() => new Promise((resolve) => { machine.closeAllConnections?.(); machine.close(() => resolve()); }));
    const connection = openRouteConnection({ kind: 'direct', url: `http://127.0.0.1:${machinePort}` }, { controlDirectory: null, relay: null });
    cleanups.push(() => connection.close());
    const sockets = createNodeSockets({
      isBlocked: () => false,
      blockedMessage: 'blocked',
      isKnown: async (nodeId) => nodeId === NODE,
      reachOf: () => 'online',
      want: () => undefined,
      isOnRelay: () => false,
      openSocket: (_nodeId, target) => connection.openSocket({ ...target, headers: { authorization: `Bearer ${HUB_TOKEN}` } }),
      authorize: composeSocketAdmission(
        createTerminalAdmission({ uiAuthController: auth, tunnelAuthController, isRequestOriginAllowed: sameHostOrigin }),
        createUpgradeAuthorizer({ uiAuthController: auth, isRequestOriginAllowed: sameHostOrigin }),
      ),
      logger: { warn: () => undefined },
    });
    const app = express();
    app.post('/auth/session', express.json(), (req, res) => auth.handleSessionCreate(req, res));
    app.post('/auth/url-token', express.json(), (req, res) => auth.handleUrlAuthToken(req, res));
    const hub = http.createServer(app);
    const hostTerminal = [];
    hub.on('upgrade', (req, socket, head) => { sockets.upgradeHandler(req, socket, head); });
    hub.on('upgrade', (req, socket) => {
      if (new URL(req.url ?? '/', 'http://localhost').pathname !== '/api/terminal/ws') return;
      hostTerminal.push(req.url);
      socket.destroy();
    });
    const hubPort = await listen(hub);
    cleanups.push(() => new Promise((resolve) => { sockets.close(); hub.closeAllConnections?.(); hub.close(() => resolve()); }));
    return { hubPort, seen, hostTerminal, sockets };
  };

  const tunnelSessions = (originOf) => {
    const revocations = new Set();
    return {
      revocations,
      controller: {
        classifyRequestScope: () => 'tunnel',
        getActiveTunnelOrigin: originOf,
        getTunnelSessionFromRequest: (req) => (String(req.headers.cookie ?? '').includes('oc_tunnel_session=valid') ? { id: 'valid' } : null),
        bindTunnelSession: (_req, onRevoke) => { revocations.add(onRevoke); return () => revocations.delete(onRevoke); },
        hubClientOf: async () => null,
        bindHubClient: () => () => undefined,
      },
    };
  };

  const open = (port, path, headers) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, ['openchamber-terminal'], { headers: { origin: `http://127.0.0.1:${port}`, ...headers } });
    ws.once('message', (data) => resolve({ ws, first: data.toString() }));
    ws.once('open', () => ws.send('hello'));
    ws.once('unexpected-response', (_req, res) => reject(Object.assign(new Error('refused'), { status: res.statusCode })));
    ws.once('error', () => undefined);
  });

  const terminalPath = (extra = '') => `/api/terminal/ws?directory=${encodeURIComponent(key('/Users/me'))}${extra}`;

  it('opens a machine terminal for a signed-in browser, a paired client\'s bearer and its URL token, and for nobody else', async () => {
    const { hubPort, seen, hostTerminal } = await startProtectedHub();

    const login = await fetch(`http://127.0.0.1:${hubPort}/auth/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
    const cookie = (login.headers.getSetCookie?.() ?? []).map((entry) => entry.split(';')[0]).join('; ');
    expect(cookie).not.toBe('');
    expect((await open(hubPort, terminalPath(), { cookie })).first).toBe('hello');

    expect((await open(hubPort, terminalPath(), { authorization: `Bearer ${CLIENT_TOKEN}` })).first).toBe('hello');

    const issued = await fetch(`http://127.0.0.1:${hubPort}/auth/url-token`, { method: 'POST', headers: { authorization: `Bearer ${CLIENT_TOKEN}`, 'content-type': 'application/json' }, body: '{}' });
    const { token } = await issued.json();
    expect(token).toMatch(/^oc_url_/);
    expect((await open(hubPort, terminalPath(`&oc_url_token=${token}`), {})).first).toBe('hello');

    await expect(open(hubPort, terminalPath(), {})).rejects.toMatchObject({ status: 401 });
    await expect(open(hubPort, terminalPath('&oc_url_token=oc_url_forged'), {})).rejects.toMatchObject({ status: 401 });

    expect(seen.upgrades).toHaveLength(3);
    expect(seen.upgrades.every((upgrade) => !upgrade.url.includes('oc_url_token'))).toBe(true);
    expect(hostTerminal).toEqual([]);
  });
  const pairedClients = () => {
    const revoked = new Set();
    const listeners = new Set();
    const subscribeRevoked = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
    return {
      authenticateBearerToken: async (token) => (token === CLIENT_TOKEN && !revoked.has('phone') ? { ok: true, clientId: 'phone', sessionToken: 'phone', client: { id: 'phone', clientKind: 'mobile' } } : null),
      subscribeRevoked,
      revoke: (id) => { revoked.add(id); for (const listener of [...listeners]) listener(id); },
    };
  };

  const withRevocation = async ({ hold = null, password = PASSWORD } = {}) => {
    const { createTunnelAuth } = await import('../tunnels/tunnel-auth.js');
    const clients = pairedClients();
    const tunnelAuthController = createTunnelAuth({ subscribeClientRevoked: clients.subscribeRevoked });
    const hub = await startProtectedHub({ tunnelAuthController, clients, hold, password });
    const mint = async () => (await (await fetch(`http://127.0.0.1:${hub.hubPort}/auth/url-token`, { method: 'POST', headers: { authorization: `Bearer ${CLIENT_TOKEN}`, 'content-type': 'application/json' }, body: '{}' })).json()).token;
    return { ...hub, clients, mint };
  };

  it('closes a paired client\'s machine terminals, by bearer and by URL token, when that client is revoked, and voids its unused URL tokens', async () => {
    const { hubPort, seen, clients, mint } = await withRevocation();
    const byBearer = await open(hubPort, terminalPath(), { authorization: `Bearer ${CLIENT_TOKEN}` });
    const byUrlToken = await open(hubPort, terminalPath(`&oc_url_token=${await mint()}`), {});
    const unused = await mint();
    const closed = Promise.all([byBearer.ws, byUrlToken.ws].map((ws) => new Promise((resolve) => ws.once('close', resolve))));
    clients.revoke('phone');
    await closed;
    while (seen.closes.length < 2) await new Promise((resolve) => { setImmediate(resolve); });
    expect(seen.closes).toHaveLength(2);
    await expect(open(hubPort, terminalPath(`&oc_url_token=${unused}`), {})).rejects.toMatchObject({ status: 401 });
  });

  it('without a password, still lets a local browser in and closes a paired client\'s terminal when that client is revoked', async () => {
    const { hubPort, seen, clients, mint } = await withRevocation({ password: null });
    const anonymous = await open(hubPort, terminalPath(), {});
    const byBearer = await open(hubPort, terminalPath(), { authorization: `Bearer ${CLIENT_TOKEN}` });
    const byUrlToken = await open(hubPort, terminalPath(`&oc_url_token=${await mint()}`), {});
    const closed = Promise.all([byBearer.ws, byUrlToken.ws].map((ws) => new Promise((resolve) => ws.once('close', resolve))));
    clients.revoke('phone');
    await closed;
    while (seen.closes.length < 2) await new Promise((resolve) => { setImmediate(resolve); });
    expect(seen.closes).toHaveLength(2);
    expect(anonymous.ws.readyState).toBe(WebSocket.OPEN);
    await expect(open(hubPort, terminalPath(), { origin: 'https://elsewhere.example' })).rejects.toMatchObject({ status: 403 });
  });

  it('does not join a terminal whose client is revoked while the hub dials the machine', async () => {
    let release;
    const hold = new Promise((resolve) => { release = resolve; });
    const { hubPort, seen, clients } = await withRevocation({ hold });
    const ws = new WebSocket(`ws://127.0.0.1:${hubPort}${terminalPath()}`, ['openchamber-terminal'], { headers: { origin: `http://127.0.0.1:${hubPort}`, authorization: `Bearer ${CLIENT_TOKEN}` } });
    ws.on('error', () => undefined);
    const ended = new Promise((resolve) => { ws.once('close', () => resolve('closed')); ws.once('unexpected-response', () => resolve('refused')); });
    while (seen.upgrades.length === 0) await new Promise((resolve) => { setImmediate(resolve); });
    clients.revoke('phone');
    release();
    expect(await ended).not.toBeUndefined();
    while (seen.closes.length === 0) await new Promise((resolve) => { setImmediate(resolve); });
    expect(seen.closes).toEqual([1008]);
  });

  it('opens a machine terminal for a browser signed in through a public tunnel, and closes it when that tunnel session ends', async () => {
    let port = 0;
    const tunnel = tunnelSessions(() => `http://127.0.0.1:${port}`);
    const { hubPort, seen } = await startProtectedHub({ tunnelAuthController: tunnel.controller });
    port = hubPort;
    const signedIn = await open(hubPort, terminalPath(), { cookie: 'oc_tunnel_session=valid' });
    expect(signedIn.first).toBe('hello');
    await expect(open(hubPort, terminalPath(), { cookie: 'oc_tunnel_session=expired' })).rejects.toMatchObject({ status: 401 });
    const closed = new Promise((resolve) => signedIn.ws.once('close', resolve));
    for (const revoke of [...tunnel.revocations]) revoke();
    await closed;
    while (seen.closes.length === 0) await new Promise((resolve) => { setImmediate(resolve); });
    expect(seen.closes).toHaveLength(1);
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

const fakeClient = ({ sendHangs = false } = {}) => Object.assign(new EventEmitter(), {
  paused: 0, resumed: 0, sent: [], closes: [], terminated: 0,
  pause() { this.paused += 1; },
  resume() { this.resumed += 1; },
  send(data, _options, callback) { this.sent.push(data); if (!sendHangs) callback(); },
  close(code) { this.closes.push(code); },
  terminate() { this.terminated += 1; },
});

const fakeUpstream = ({ send }) => {
  const listeners = { message: null, close: null };
  return {
    protocol: '',
    closes: [],
    terminated: 0,
    send,
    close(code) { this.closes.push(code); },
    terminate() { this.terminated += 1; },
    onMessage: (listener) => { listeners.message = listener; },
    onClose: (listener) => { listeners.close = listener; },
    pause: () => undefined,
    resume: () => undefined,
    emit: (message) => listeners.message(message),
    end: (code, reason = '') => listeners.close(code, reason),
  };
};

const manualTimers = () => {
  const pending = new Set();
  return {
    setTimer: (callback) => { const timer = { callback }; pending.add(timer); return timer; },
    clearTimer: (timer) => { pending.delete(timer); },
    fire: () => { for (const timer of [...pending]) { pending.delete(timer); timer.callback(); } },
  };
};
const tick = () => new Promise((resolve) => { setImmediate(resolve); });

describe('terminating a relay socket', () => {
  it('ends the machine\'s socket through the tunnel, not only on the hub', async () => {
    const seen = { upgrades: [], closes: [] };
    const fixture = await startRelayFixture((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ token: 'oc_url_t' }));
    }, { onUpgrade: echoSockets(seen) });
    const tunnels = createRelayTunnels({ appVersion: '9.9.9', platform: 'test-hub' });
    cleanups.push(() => fixture.close(), () => tunnels.close());
    const upstream = await tunnels.connection(fixture.route).openSocket({ pathWithQuery: '/api/terminal/ws', protocols: [], sendOrigin: true, headers: { authorization: `Bearer ${HUB_TOKEN}` } });
    upstream.terminate();
    while (seen.closes.length === 0) await new Promise((resolve) => { setImmediate(resolve); });
    expect(seen.closes).toHaveLength(1);
  });
});

describe('joinSockets as a state machine', () => {
  const harness = ({ maxQueuedBytes, highWaterBytes = 1 } = {}) => {
    const log = [];
    const timers = manualTimers();
    const clientSends = [];
    const machineSends = [];
    const client = Object.assign(new EventEmitter(), {
      got: [],
      pause() { log.push('client.pause'); },
      resume() { log.push('client.resume'); },
      send(data, _options, callback) { this.got.push(String(data)); clientSends.push(callback); },
      close(code) { log.push(`client.close ${code}`); },
      terminate() { log.push('client.terminate'); },
    });
    const listeners = { message: null, close: null };
    const upstream = {
      protocol: '',
      got: [],
      send(message) { this.got.push(String(message.data)); return new Promise((resolve, reject) => { machineSends.push({ resolve, reject }); }); },
      close(code) { log.push(`machine.close ${code}`); },
      terminate() { log.push('machine.terminate'); },
      onMessage: (listener) => { listeners.message = listener; },
      onClose: (listener) => { listeners.close = listener; },
      pause() { log.push('machine.pause'); },
      resume() { log.push('machine.resume'); },
    };
    const limits = { ...timers, highWaterBytes };
    if (maxQueuedBytes !== undefined) limits.maxQueuedBytes = maxQueuedBytes;
    const join = joinSockets(client, upstream, limits);
    const actions = {
      clientSays: (text) => client.emit('message', Buffer.from(text), false),
      machineSays: (text) => listeners.message({ data: text, binary: false }),
      clientCloses: (code) => client.emit('close', code, Buffer.from('')),
      machineCloses: (code) => listeners.close(code, ''),
      clientTakes: () => clientSends.shift()(),
      clientRefuses: () => clientSends.shift()(new Error('closing')),
      machineTakes: () => machineSends.shift().resolve(),
      machineRefuses: () => machineSends.shift().reject(new Error('The machine\'s socket is closed')),
      deadlines: () => timers.fire(),
    };
    return { log, client, upstream, join, actions };
  };

  const open = { client: 'open', machine: 'open' };
  const cases = [
    {
      name: 'terminal input below the byte watermark leaves its source reading',
      limits: { highWaterBytes: 1024 },
      steps: [['clientSays', 'a'], ['clientSays', 'b'], ['machineTakes'], ['machineTakes']],
      client: [], machine: ['a', 'b'], calls: [],
      state: { endpoints: open, directions: { toMachine: 'open', toClient: 'open' } },
    },
    {
      name: 'the machine closes after its output: the output, then its close code, reach the client',
      steps: [['machineSays', 'out'], ['machineCloses', 1000], ['clientTakes']],
      client: ['out'], machine: [],
      calls: ['machine.pause', 'client.close 1000'],
      state: { endpoints: { client: 'closing', machine: 'closed' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'the machine in CLOSING refuses browser input: a one-way stop, its last output still drains, then its own close code',
      steps: [['machineSays', 'last'], ['clientSays', 'typed'], ['machineRefuses'], ['machineCloses', 1000], ['clientTakes']],
      client: ['last'], machine: ['typed'],
      calls: ['machine.pause', 'client.pause', 'client.resume', 'machine.resume', 'machine.close 1011', 'client.close 1000'],
      state: { endpoints: { client: 'closing', machine: 'closed' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'the client closes: input already queued reaches the machine before the close',
      steps: [['clientSays', 'a'], ['clientCloses', 1001], ['machineTakes']],
      client: [], machine: ['a'],
      calls: ['client.pause', 'machine.close 1001'],
      state: { endpoints: { client: 'closed', machine: 'closing' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'a stalled machine is terminated at once and the client gets 1011',
      steps: [['clientSays', 'a'], ['deadlines']],
      client: [], machine: ['a'],
      calls: ['client.pause', 'machine.terminate', 'client.resume', 'client.close 1011'],
      state: { endpoints: { client: 'closing', machine: 'closed' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'a stalled client is terminated at once and the machine gets 1011',
      steps: [['machineSays', 'a'], ['deadlines']],
      client: ['a'], machine: [],
      calls: ['machine.pause', 'client.terminate', 'machine.resume', 'machine.close 1011'],
      state: { endpoints: { client: 'closed', machine: 'closing' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'a queue toward the client past its bound terminates the client',
      limits: { maxQueuedBytes: 4 },
      steps: [['machineSays', 'abc'], ['machineSays', 'def']],
      client: ['abc'], machine: [],
      calls: ['machine.pause', 'client.terminate', 'machine.resume', 'machine.close 1011'],
      state: { endpoints: { client: 'closed', machine: 'closing' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'a survivor that never finishes closing is terminated once, and never again',
      steps: [['machineCloses', 1000], ['deadlines'], ['deadlines']],
      client: [], machine: [],
      calls: ['client.close 1000', 'client.terminate'],
      state: { endpoints: { client: 'closed', machine: 'closed' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'a survivor that finishes closing has its deadline cleared',
      steps: [['machineCloses', 1000], ['clientCloses', 1000], ['deadlines']],
      client: [], machine: [],
      calls: ['client.close 1000'],
      state: { endpoints: { client: 'closed', machine: 'closed' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'a stalled endpoint dropped by its stall is not terminated again by any later deadline',
      steps: [['clientSays', 'a'], ['deadlines'], ['clientCloses', 1000], ['deadlines'], ['machineTakes']],
      client: [], machine: ['a'],
      calls: ['client.pause', 'machine.terminate', 'client.resume', 'client.close 1011'],
      state: { endpoints: { client: 'closed', machine: 'closed' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'a client paused behind a machine that died is resumed before it is asked to close',
      steps: [['clientSays', 'a'], ['machineCloses', 1006]],
      client: [], machine: ['a'],
      calls: ['client.pause', 'client.resume', 'client.close 1000'],
      state: { endpoints: { client: 'closing', machine: 'closed' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'a client refusing a write is asked to close; the machine stays open until the client\'s close arrives',
      steps: [['machineSays', 'a'], ['clientRefuses']],
      client: ['a'], machine: [],
      calls: ['machine.pause', 'machine.resume', 'client.close 1011'],
      state: { endpoints: { client: 'closing', machine: 'open' }, directions: { toMachine: 'open', toClient: 'closed' } },
    },
    {
      name: 'then the client\'s close reaches the machine with a code it may send',
      steps: [['machineSays', 'a'], ['clientRefuses'], ['clientCloses', 1006]],
      client: ['a'], machine: [],
      calls: ['machine.pause', 'machine.resume', 'client.close 1011', 'machine.close 1000'],
      state: { endpoints: { client: 'closed', machine: 'closing' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'nothing is written toward a peer that closed, or from a source that closed',
      steps: [['machineCloses', 1000], ['machineSays', 'late'], ['clientSays', 'late']],
      client: [], machine: [],
      calls: ['client.close 1000'],
      state: { endpoints: { client: 'closing', machine: 'closed' }, directions: { toMachine: 'closed', toClient: 'closed' } },
    },
    {
      name: 'both open: messages pass in order, one at a time, and nothing closes',
      steps: [['clientSays', 'a'], ['clientSays', 'b'], ['machineTakes'], ['machineTakes']],
      client: [], machine: ['a', 'b'],
      calls: ['client.pause', 'client.resume'],
      state: { endpoints: open, directions: { toMachine: 'open', toClient: 'open' } },
    },
  ];

  it.each(cases)('$name', async ({ steps, limits, client: toClient, machine: toMachine, calls, state }) => {
    const { log, client, upstream, join, actions } = harness(limits);
    for (const [action, argument] of steps) {
      actions[action](argument);
      await tick();
    }
    expect(client.got).toEqual(toClient);
    expect(upstream.got).toEqual(toMachine);
    expect(log).toEqual(calls);
    expect(join.state()).toEqual(state);
  });

  it('drops a stalled relay stream at once with an abort, not a close queued behind the stalled data', async () => {
    const timers = manualTimers();
    const socket = { readyState: 1, protocol: '', bufferedAmount: 0, closed: [], aborted: [], onopen: null, onmessage: null, onclose: null, onerror: null, send() { this.bufferedAmount = 500; }, close(code) { this.closed.push(code); }, abort(reason) { this.aborted.push(reason); } };
    const opening = openRelayUpstream(() => socket, { highWater: 100, stallMs: 60_000 });
    socket.onopen();
    const upstream = await opening;
    const client = fakeClient();
    joinSockets(client, upstream, timers);
    client.emit('message', Buffer.from('typed'), false);
    await tick();
    timers.fire();
    expect(socket.aborted).toHaveLength(1);
    expect(socket.closed).toEqual([]);
    expect(client.closes).toEqual([1011]);
  });
});

describe('a relay socket', () => {
  const relaySocket = () => {
    const socket = { readyState: 1, protocol: '', bufferedAmount: 0, sent: [], aborted: [], onopen: null, onmessage: null, onclose: null, onerror: null, send(data) { this.sent.push(data); }, close() {}, abort(reason) { this.aborted.push(reason); } };
    return socket;
  };

  it('keeps messages that arrive before anyone listens, and lets a send finish only once the tunnel drained', async () => {
    const socket = relaySocket();
    const opening = openRelayUpstream(() => socket, { highWater: 100, stallMs: 60_000 });
    socket.onopen();
    socket.onmessage({ data: 'first output' });
    const upstream = await opening;
    const received = [];
    upstream.onMessage((message) => received.push(message.data));
    expect(received).toEqual(['first output']);

    socket.bufferedAmount = 500;
    let sent = false;
    const sending = upstream.send({ data: 'x', binary: false }).then(() => { sent = true; });
    await tick();
    expect(sent).toBe(false);
    socket.bufferedAmount = 0;
    await sending;
    expect(sent).toBe(true);
  });

  it('delivers the machine\'s last output before its close, also when both came before the join', async () => {
    const socket = relaySocket();
    const opening = openRelayUpstream(() => socket, { highWater: 100, stallMs: 60_000 });
    socket.onopen();
    socket.onmessage({ data: 'last line' });
    socket.onmessage({ data: 'exit 0' });
    socket.onclose({ code: 1000, reason: 'done' });
    const upstream = await opening;
    const events = [];
    const releases = [];
    const client = Object.assign(fakeClient(), {
      send(data, _options, callback) { events.push(`send ${data}`); releases.push(callback); },
      close(code) { events.push(`close ${code}`); },
    });
    joinSockets(client, upstream);
    await tick();
    expect(events).toEqual(['send last line']);
    releases.shift()();
    await tick();
    releases.shift()();
    await tick();
    expect(events).toEqual(['send last line', 'send exit 0', 'close 1000']);
  });

  it('drops a stuck stream for good on terminate, and stops waiting for a drain once the socket closed', async () => {
    const socket = relaySocket();
    const opening = openRelayUpstream(() => socket, { highWater: 100, stallMs: 60_000 });
    socket.onopen();
    const upstream = await opening;
    socket.bufferedAmount = 500;
    const sending = upstream.send({ data: 'x', binary: false });
    socket.readyState = 3;
    await expect(sending).rejects.toThrow('closed');
    upstream.terminate();
    expect(socket.aborted).toHaveLength(1);
  });

  it('fails a send the tunnel never drains', async () => {
    const socket = relaySocket();
    const opening = openRelayUpstream(() => socket, { highWater: 100, stallMs: 0 });
    socket.onopen();
    const upstream = await opening;
    socket.bufferedAmount = 500;
    await expect(upstream.send({ data: 'x', binary: false })).rejects.toThrow('stopped taking data');
  });
});

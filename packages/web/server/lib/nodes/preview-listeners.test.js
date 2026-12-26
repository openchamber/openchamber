// A browser on the hub's own computer opens a machine's dev server through a loopback listener
// the hub binds: each connection is the machine's own dev tunnel, here a real dev tunnel runtime
// in front of a real dev server, reached the way a route connection reaches a machine.

import http from 'node:http';

import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';

import { createDevTunnelRuntime } from '../dev-tunnel/runtime.js';
import { consumeRelayProof, relayProofHeaders } from '../relay/provenance.js';
import { BUN_OUTDATED, NodeError } from './errors.js';
import { registerNodesRoutes } from './http.js';
import { nodeKeyOf } from './paths.js';
import { PREVIEW_IDLE_MS, createPreviewListeners, isOnHubComputer } from './preview-listeners.js';
import { openWsUpstream } from './upstream-socket.js';

const NODE = 'a1b2c3d4e5f6';
const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const stop = (server) => () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); });

const startMachine = async () => {
  const dev = http.createServer((req, res) => res.end(`dev:${req.url}`));
  const devPort = await listen(dev);
  cleanups.push(stop(dev));
  const machine = http.createServer((_req, res) => res.end('machine'));
  const runtime = createDevTunnelRuntime({
    server: machine,
    discoverDevServers: async () => ({ ok: true, servers: [{ port: devPort, url: `http://localhost:${devPort}/`, command: 'node', pid: 1 }] }),
    uiAuthController: { enabled: true, resolveAuthContext: async (req) => (req.headers.authorization === 'Bearer hub' ? { type: 'client' } : null) },
    isRequestOriginAllowed: async () => false,
    rejectWebSocketUpgrade: (socket, status, message) => {
      socket.write(`HTTP/1.1 ${status} ${message}\r\n\r\n`);
      socket.destroy();
    },
    logger: { warn: () => undefined },
  });
  const machinePort = await listen(machine);
  cleanups.push(async () => {
    runtime.dispose();
    await stop(machine)();
  });
  return { devPort, machinePort };
};

const get = (port, path = '/') => new Promise((resolve, reject) => {
  const request = http.get({ host: '127.0.0.1', port, path, agent: false }, (response) => {
    let body = '';
    response.on('data', (chunk) => { body += chunk; });
    response.on('end', () => resolve(body));
  });
  request.on('error', reject);
  request.setTimeout(5_000, () => request.destroy(new Error('timeout')));
});

const manualTimers = () => {
  const armed = new Set();
  return {
    armed,
    setTimer: (callback, ms) => {
      const timer = { callback, ms, unref: () => undefined };
      armed.add(timer);
      return timer;
    },
    clearTimer: (timer) => { armed.delete(timer); },
    fire: () => {
      for (const timer of [...armed]) {
        armed.delete(timer);
        timer.callback();
      }
    },
  };
};

const startListeners = async (machinePort, timers = manualTimers()) => {
  const opened = [];
  const wanted = [];
  const previews = createPreviewListeners({
    openSocket: (nodeId, target) => {
      opened.push({ nodeId, ...target });
      return openWsUpstream({ url: `ws://127.0.0.1:${machinePort}${target.pathWithQuery}`, protocols: target.protocols, headers: { authorization: 'Bearer hub' } });
    },
    want: (nodeId) => wanted.push(nodeId),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    logger: { warn: () => undefined },
  });
  cleanups.push(() => previews.closeAll());
  return { previews, opened, wanted, timers };
};

it('shows why this Bun cannot open a preview as the page itself', async () => {
  const sentence = 'Update Bun to 1.4.4 or later';
  const lines = [];
  const listeners = createPreviewListeners({ openSocket: () => Promise.reject(new NodeError(BUN_OUTDATED, sentence)), want: () => undefined, logger: { warn: (line) => lines.push(line) } });
  cleanups.push(() => listeners.closeAll());
  const port = await listeners.open(NODE, 5173);
  expect(await get(port)).toBe(sentence);
  expect(lines).toEqual([`[nodes] preview of machine ${NODE} failed: ${BUN_OUTDATED}: ${sentence}`]);
});

describe('preview listeners', () => {
  it('serves a machine\'s dev server on a loopback port of the hub, through the machine\'s own dev tunnel', async () => {
    const { devPort, machinePort } = await startMachine();
    const { previews, opened, wanted } = await startListeners(machinePort);

    const localPort = await previews.open(NODE, devPort);
    expect(await get(localPort, '/app?x=1')).toBe('dev:/app?x=1');
    expect(opened).toEqual([{ nodeId: NODE, pathWithQuery: `/api/dev-tunnel?port=${devPort}`, protocols: [], sendOrigin: false }]);
    expect(wanted).toEqual([NODE]);
    expect(await previews.open(NODE, devPort)).toBe(localPort);
  });

  it('closes a listener a minute after its last connection, and opens a new one when asked again', async () => {
    const { devPort, machinePort } = await startMachine();
    const { previews, timers } = await startListeners(machinePort);

    const first = await previews.open(NODE, devPort);
    expect([...timers.armed].map((timer) => timer.ms)).toEqual([PREVIEW_IDLE_MS]);
    expect(await get(first)).toBe('dev:/');
    await expect.poll(() => [...timers.armed].length).toBe(1);

    timers.fire();
    await expect(get(first)).rejects.toThrow();
    const second = await previews.open(NODE, devPort);
    expect(await get(second)).toBe('dev:/');
  });

  it('gives a listener that is asked for again another full minute', async () => {
    const { devPort, machinePort } = await startMachine();
    const { previews, timers } = await startListeners(machinePort);
    const localPort = await previews.open(NODE, devPort);
    const [first] = [...timers.armed];
    expect(await previews.open(NODE, devPort)).toBe(localPort);
    const [renewed] = [...timers.armed];
    expect(timers.armed.size).toBe(1);
    expect(renewed).not.toBe(first);
    expect(renewed.ms).toBe(PREVIEW_IDLE_MS);
  });

  it('keeps a listener open while a connection is open', async () => {
    const { devPort, machinePort } = await startMachine();
    const { previews, timers } = await startListeners(machinePort);
    const localPort = await previews.open(NODE, devPort);
    const held = await new Promise((resolve) => {
      const request = http.request({ host: '127.0.0.1', port: localPort, method: 'POST', path: '/slow', headers: { 'content-length': '10' } });
      request.on('socket', (socket) => socket.on('connect', () => resolve(request)));
      request.on('error', () => undefined);
      request.write('12345');
    });
    await expect.poll(() => timers.armed.size).toBe(0);
    held.destroy();
    await expect.poll(() => timers.armed.size).toBe(1);
  });
});

describe('who may ask for a preview listener', () => {
  const local = (overrides = {}) => ({ headers: { host: 'localhost:3000', ...overrides.headers }, socket: { remoteAddress: overrides.remoteAddress ?? '127.0.0.1' } });
  const checks = { isLocalScope: () => true, isHubCaller: async () => false };

  it('is a browser on the hub\'s own computer, reached directly', async () => {
    expect(await isOnHubComputer(local(), checks)).toBe(true);
    expect(await isOnHubComputer(local({ headers: { host: '127.0.0.1:3000' }, remoteAddress: '::ffff:127.0.0.1' }), checks)).toBe(true);
    expect(await isOnHubComputer(local({ headers: { host: '[::1]:3000' }, remoteAddress: '::1' }), checks)).toBe(true);
  });

  it('is not a peer from the network, a request through a public tunnel, a proxy or the relay', async () => {
    expect(await isOnHubComputer(local({ remoteAddress: '192.168.1.20' }), checks)).toBe(false);
    expect(await isOnHubComputer(local({ headers: { host: 'demo.trycloudflare.com' } }), checks)).toBe(false);
    expect(await isOnHubComputer(local({ headers: { 'x-forwarded-for': '203.0.113.9' } }), checks)).toBe(false);
    expect(await isOnHubComputer(local({ headers: { 'x-forwarded-for': '127.0.0.1' } }), checks)).toBe(false);
    expect(await isOnHubComputer(local({ headers: { 'cf-connecting-ip': '203.0.113.9' } }), checks)).toBe(false);
    expect(await isOnHubComputer(local(), { ...checks, isLocalScope: () => false })).toBe(false);
    const relayed = local({ headers: relayProofHeaders() });
    consumeRelayProof(relayed);
    expect(await isOnHubComputer(relayed, checks)).toBe(false);
  });

  it('is not a name that only starts like a loopback address, nor a same-host proxy that rewrote Host', async () => {
    expect(await isOnHubComputer(local({ headers: { host: '127.evil.example:3000' } }), checks)).toBe(false);
    expect(await isOnHubComputer(local({ headers: { host: 'localhost.evil.example' } }), checks)).toBe(false);
    expect(await isOnHubComputer(local({ headers: { 'x-forwarded-proto': 'https' } }), checks)).toBe(false);
    expect(await isOnHubComputer(local({ headers: { forwarded: 'for=203.0.113.9' } }), checks)).toBe(false);
    expect(await isOnHubComputer(local({ headers: { 'x-real-ip': '203.0.113.9' } }), checks)).toBe(false);
  });

  it('is not a hub, even one that reaches this computer through an SSH forward', async () => {
    expect(await isOnHubComputer(local({ headers: { authorization: 'Bearer hub' } }), { ...checks, isHubCaller: async (req) => req.headers.authorization === 'Bearer hub' })).toBe(false);
  });
});

describe('POST /api/openchamber/nodes/preview-listeners', () => {
  const startHub = async ({ reach = 'online', opens = [] } = {}) => {
    const app = express();
    registerNodesRoutes(app, {
      express,
      getHost: () => ({ isKnown: async (nodeId) => nodeId === NODE, reachOf: () => reach }),
      blockedMessage: 'blocked',
      previews: { open: async (nodeId, port) => { opens.push({ nodeId, port }); return 49_152; }, closeAll: () => undefined },
      localName: () => 'studio',
      isHubComputer: (req) => isOnHubComputer(req, { isLocalScope: () => true, isHubCaller: async (peer) => peer.headers.authorization === 'Bearer hub' }),
    });
    const server = http.createServer(app);
    const port = await listen(server);
    cleanups.push(stop(server));
    return (body, headers = {}) => fetch(`http://127.0.0.1:${port}/api/openchamber/nodes/preview-listeners`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
      .then(async (response) => ({ status: response.status, json: await response.json() }));
  };

  it('answers the listener\'s address for a folder of a machine', async () => {
    const opens = [];
    const send = await startHub({ opens });
    const answer = await send({ directory: nodeKeyOf(NODE, '/home/me/app'), port: 5173 });
    expect(answer).toEqual({ status: 200, json: { url: 'http://openchamber-preview.localhost:49152' } });
    expect(opens).toEqual([{ nodeId: NODE, port: 5173 }]);
  });

  it('refuses a browser elsewhere, a folder that is not a machine\'s, an unknown or unreachable machine', async () => {
    const send = await startHub();
    expect((await send({ directory: nodeKeyOf(NODE, '/a'), port: 5173 }, { 'x-forwarded-for': '203.0.113.9' })).json).toMatchObject({ code: 'preview_not_local', hub: 'studio' });
    expect((await send({ directory: nodeKeyOf(NODE, '/a'), port: 5173 }, { authorization: 'Bearer hub' })).json.code).toBe('preview_not_local');
    expect((await send({ directory: '/Users/me/app', port: 5173 })).json.code).toBe('invalid_request');
    expect((await send({ directory: nodeKeyOf('0f0f0f0f0f0f', '/a'), port: 5173 })).json.code).toBe('node_not_found');
    const unreachable = await startHub({ reach: 'unreachable' });
    expect((await unreachable({ directory: nodeKeyOf(NODE, '/a'), port: 5173 })).status).toBe(503);
  });
});

import fs from 'node:fs';
import dns from 'node:dns';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';

import { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { createNodeEventSources } from './events.js';
import { createNodesHost } from './host.js';
import { registerNodesRoutes } from './http.js';
import { createNodeRegistry } from './registry.js';
import { createNodeSessions } from './sessions.js';
import { createDesktopWindows } from './windows.js';

const opened = [];
afterEach(async () => {
  for (const close of opened.splice(0)) await close();
});

const startMachine = (serverId) => new Promise((resolve) => {
  const authorizations = [];
  const machine = { refuses: false };
  const server = http.createServer(async (req, res) => {
    req.resume();
    if (machine.serveEvents && /^\/api\/(?:event|openchamber\/events)\?/.test(req.url)) {
      res.writeHead(200, { 'content-type': 'text/event-stream' }).write(': open\n\n');
      if (req.url.startsWith('/api/openchamber/events')) machine.control = res;
      return;
    }
    if (machine.revokeFails && req.method === 'DELETE' && req.url.startsWith('/api/client-auth/clients/')) return res.writeHead(500).end('{}');
    if (req.url === '/api/config/machine-classification/token') machine.classifierHosts.push(req.headers.host);
    if (req.url !== '/health') authorizations.push(req.headers.authorization ?? null);
    if (req.url === '/api/client-auth/clients/hub-exchange') {
      await machine.onExchange?.();
      if (machine.exchangeRefused) return res.writeHead(403).end(JSON.stringify({ code: 'account_access_revoked' }));
      if (machine.exchangeToken) return res.writeHead(201).end(JSON.stringify({ client: { id: 'renewed-hub', clientKind: 'hub' }, token: machine.exchangeToken }));
    }
    if (req.url === '/api/openchamber/node/status') await machine.onStatus?.(req.headers.authorization);
    if (machine.refuses && req.url !== '/health' && (!machine.exchangeToken || req.headers.authorization !== `Bearer ${machine.exchangeToken}`)) {
      return res.writeHead(401).end('{}');
    }
    const body = req.url === '/health' ? { serverId }
      : req.url === '/api/openchamber/node/status' ? { v: 1, serverId, name: 'studio', version: '9.9.9', platform: 'linux', capabilities: [], slots: { total: 1, busy: 0, free: 1 } }
        : req.url === '/api/openchamber/node/projects' ? { projects: machine.projects ?? [] } : { ok: true };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1', () => {
    opened.push(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }));
    resolve(Object.assign(machine, { url: `http://127.0.0.1:${server.address().port}`, authorizations, classifierHosts: [] }));
  });
});

const fakeRelay = { allows: () => false, connection: () => { throw new Error('no relay'); }, wake: () => undefined, retire: () => undefined, close: () => undefined };

it('forwards through a verified route while the last-seen record is being saved', async () => {
  const machine = await startMachine('srv');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-route-status-'));
  const registry = createNodeRegistry({ directory });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv', source: 'pairing', routes: [{ kind: 'direct', url: machine.url }], clientId: 'hub', token: 'oc_client_fixture', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  const recordFile = path.join(directory, 'nodes.json');
  let published = false;
  let settling = false;
  const release = Promise.withResolvers();
  const renameSync = fs.renameSync.bind(fs);
  const rename = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    renameSync(from, to);
    if (to === recordFile) published = true;
  });
  const originalStat = fs.promises.stat.bind(fs.promises);
  const stat = vi.spyOn(fs.promises, 'stat').mockImplementation(async (file, options) => {
    // Hold the writer's post-rename read while the request reads the same registry.
    if (file === recordFile && published && !settling) {
      settling = true;
      await release.promise;
    }
    return originalStat(file, options);
  });
  try {
    await host.retry(node.id);
    await vi.waitFor(() => expect(settling).toBe(true));
    const answer = await host.request(node.id, { method: 'GET', path: '/api/session/example', timeoutMs: 1000 });
    expect(answer.status).toBe(200);
    answer.body.resume();
  } finally {
    release.resolve();
    await registry.update(node.id, (record) => record);
    stat.mockRestore();
    rename.mockRestore();
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('reads the project report again when the machine says a worktree changed', async () => {
  const machine = await startMachine('srv');
  const project = (worktrees) => ({ directory: '/srv/app', name: 'app', identity: null, defaultBranch: 'main', worktrees });
  machine.projects = [project([])];
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-project-reread-'));
  const registry = createNodeRegistry({ directory });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv', source: 'pairing', routes: [{ kind: 'direct', url: machine.url }], clientId: 'hub', token: 'oc_client_fixture', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  try {
    await host.retry(node.id);
    await vi.waitFor(() => expect(host.liveOf(node.id).projects).toEqual([project([])]));
    // A worktree made on the machine after the last read: the next scheduled probe is a minute away.
    machine.projects = [project([{ directory: '/srv/.wt/fix', branch: 'fix' }])];
    host.rereadProjects(node.id);
    await vi.waitFor(() => expect(host.liveOf(node.id).projects).toEqual(machine.projects));
  } finally {
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('reports the account link refusal when retrying a saved window with or without a previously linked hub', async () => {
  const studio = await startMachine('srv-studio');
  studio.exchangeRefused = true;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-link-refusal-'));
  const registry = createNodeRegistry({ directory });
  const windows = createDesktopWindows({ directory });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  const app = express();
  const renewAccountNode = vi.fn(async () => null);
  registerNodesRoutes(app, { express, getHost: () => host, renewAccountNode });
  const retry = async (id) => (await request(app).post(`/api/openchamber/nodes/${id}/retry`).expect(200)).body.node;
  try {
    await windows.writeHosts([{ id: 'studio', label: 'Studio', url: studio.url, clientToken: 'oc_client_window' }]);
    const [pending] = await registry.machines();
    expect(await retry(pending.id)).toMatchObject({ linked: false, errorCode: 'account_access_revoked' });

    const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'account', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_hub', last: null }, { recordId: pending.id });
    studio.refuses = true;
    expect(await retry(node.id)).toMatchObject({ linked: true, reach: 'refused', errorCode: 'account_access_revoked' });
    expect(studio.authorizations.filter((authorization) => authorization === 'Bearer oc_client_window')).toHaveLength(2);
    expect(await host.list()).toMatchObject([{ id: node.id, errorCode: 'account_access_revoked' }]);
    expect(renewAccountNode).not.toHaveBeenCalled();

    studio.exchangeRefused = false;
    studio.exchangeToken = 'oc_client_renewed';
    expect(await retry(node.id)).toMatchObject({ id: node.id, linked: true, reach: 'online', errorCode: null });
    expect(await registry.tokenOf(node.id)).toBe(studio.exchangeToken);
  } finally {
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('rechecks the new hub token when a probe with the old token started during exchange', async () => {
  const studio = await startMachine('srv-studio');
  studio.refuses = true;
  studio.exchangeToken = 'oc_client_renewed';
  const exchangeStarted = Promise.withResolvers();
  const finishExchange = Promise.withResolvers();
  const oldProbeStarted = Promise.withResolvers();
  const finishOldProbe = Promise.withResolvers();
  studio.onExchange = () => {
    exchangeStarted.resolve();
    return finishExchange.promise;
  };
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-link-probe-'));
  const registry = createNodeRegistry({ directory });
  const windows = createDesktopWindows({ directory });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  const app = express();
  registerNodesRoutes(app, { express, getHost: () => host });
  try {
    await windows.writeHosts([{ id: 'studio', label: 'Studio', url: studio.url, clientToken: 'oc_client_window' }]);
    const [pending] = await registry.machines();
    const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_old', last: null }, { recordId: pending.id });
    const retry = request(app).post(`/api/openchamber/nodes/${node.id}/retry`).expect(200).then((response) => response.body.node);
    await exchangeStarted.promise;

    studio.onStatus = (authorization) => {
      if (authorization !== 'Bearer oc_client_old') return;
      oldProbeStarted.resolve();
      return finishOldProbe.promise;
    };
    const oldProbe = host.retry(node.id);
    await oldProbeStarted.promise;
    const saved = Promise.withResolvers();
    const stop = host.onChange(() => {
      void registry.tokenOf(node.id).then((token) => {
        if (token === studio.exchangeToken) saved.resolve();
      });
    });
    try {
      finishExchange.resolve();
      await saved.promise;
      finishOldProbe.resolve();
      await oldProbe;
      expect(await retry).toMatchObject({ id: node.id, reach: 'online', errorCode: null });
    } finally {
      stop();
    }
  } finally {
    finishExchange.resolve();
    finishOldProbe.resolve();
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('blocks file bytes on the verified HTTP network route and allows loopback even with another saved address', async () => {
  const studio = await startMachine('srv-studio');
  const lookup = vi.spyOn(dns, 'lookup').mockImplementation((_hostname, _options, callback) => {
    callback(null, [{ family: 4, address: '127.0.0.1' }]);
  });
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-file-route-'));
  const registry = createNodeRegistry({ directory });
  const networkUrl = studio.url.replace('127.0.0.1', 'studio.example.invalid');
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: networkUrl }], clientId: 'hub', token: 'oc_client_hub', last: null });
  let clock = 1_000_000;
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false, now: () => clock });
  const files = { path: '/api/openchamber/node/projects/files', method: 'POST', body: Buffer.from('fixture files'), timeoutMs: 5_000 };
  try {
    await host.retry(node.id);
    expect(host.reachOf(node.id)).toBe('online');
    const before = studio.authorizations.length;
    await expect(host.request(node.id, files, { requireSecureRoute: true })).rejects.toMatchObject({ code: 'insecure_route' });
    expect(studio.authorizations).toHaveLength(before);

    const credential = { path: '/api/config/machine-classification/token', method: 'PUT', body: Buffer.from('{}'), timeoutMs: 5_000 };
    await expect(host.request(node.id, credential)).rejects.toMatchObject({ code: 'insecure_route' });
    await registry.update(node.id, (entry) => ({ ...entry, routes: [{ kind: 'direct', url: networkUrl }, { kind: 'direct', url: studio.url }] }));
    clock += 10_000;
    await host.retry(node.id);
    const written = await host.request(node.id, credential);
    written.body.resume();
    expect(studio.classifierHosts).toEqual([new URL(studio.url).host]);

    await registry.update(node.id, (entry) => ({ ...entry, routes: [{ kind: 'direct', url: studio.url }, { kind: 'direct', url: networkUrl }] }));
    clock += 10_000;
    await host.retry(node.id);
    const sent = await host.request(node.id, files, { requireSecureRoute: true });
    expect(sent.status).toBe(200);
    sent.body.resume();
  } finally {
    host.close();
    lookup.mockRestore();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('sends no token over an edited address until a probe has verified it', async () => {
  const studio = await startMachine('srv-studio');
  const stranger = await startMachine('srv-other');
  const registry = createNodeRegistry({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-host-')) });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_hub', last: null });
  let clock = 1_000_000;
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false, now: () => clock });
  try {
    await host.retry(node.id);
    expect(host.reachOf(node.id)).toBe('online');

    await registry.update(node.id, (entry) => ({ ...entry, routes: [{ kind: 'direct', url: stranger.url }] }));
    clock += 10_000;
    await host.request(node.id, { path: '/api/session', timeoutMs: 5_000 }).catch(() => undefined);
    expect(stranger.authorizations).toEqual([]);
    expect(host.reachOf(node.id)).not.toBe('online');
  } finally {
    host.close();
  }
});

it('notices at once that a machine revoked the hub, without waiting for the next probe', async () => {
  const studio = await startMachine('srv-studio');
  const registry = createNodeRegistry({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-host-')) });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'pairing', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_hub', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  try {
    await host.retry(node.id);
    expect(host.reachOf(node.id)).toBe('online');
    studio.refuses = true;
    const refused = new Promise((resolve) => host.onChange(() => { if (host.reachOf(node.id) === 'refused') resolve(true); }));
    const answer = await host.request(node.id, { path: '/api/session', timeoutMs: 5_000 });
    expect(answer.status).toBe(401);
    expect(await refused).toBe(true);
  } finally {
    host.close();
  }
});

// A hub-linked machine on a direct route that refuses to revoke the hub's token, followed by the real event sources.
const followRemovableMachine = async () => {
  const machine = await startMachine('srv');
  machine.serveEvents = true;
  machine.revokeFails = true;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-removal-notices-'));
  const registry = createNodeRegistry({ directory });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv', source: 'pairing', routes: [{ kind: 'direct', url: machine.url }], clientId: 'hub', token: 'oc_client_fixture', last: null });
  const clock = { skew: 0 };
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false, now: () => Date.now() + clock.skew });
  const quiet = { warn: () => undefined };
  const hub = createGlobalMessageStreamHub({ buildOpenCodeUrl: (route) => `http://127.0.0.1:1${route}`, getOpenCodeAuthHeaders: () => ({}), deltaCoalesceWindowMs: 0, fetchImpl: async () => { throw new Error('no host upstream here'); } });
  const notices = [];
  const events = createNodeEventSources({ host, hub, sessions: createNodeSessions({ host, readHubProjects: async () => [], logger: quiet }), logger: quiet, stallTimeoutMs: 0, stateStallTimeoutMs: 0, broadcastUiEvent: (event) => {
    if (event.type === 'openchamber:terminal-sessions-changed') notices.push(event.properties.nodeId);
  } });
  const reread = vi.spyOn(host, 'rereadProjects');
  // Two terminal changes, so one notice goes out and one waits for the end of the window, then a worktree change that shows the hub has read both.
  const change = async () => {
    const before = reread.mock.calls.length;
    const event = (type) => `data: ${JSON.stringify({ type, properties: {} })}\n\n`;
    machine.control.write(event('openchamber:terminal-sessions-changed') + event('openchamber:terminal-sessions-changed') + event('openchamber:worktree-changed'));
    await vi.waitFor(() => expect(reread.mock.calls.length).toBeGreaterThan(before));
  };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  opened.unshift(() => {
    vi.useRealTimers();
    events.close();
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  await host.retry(node.id);
  await events.follow();
  await vi.waitFor(() => expect(notices).toEqual([node.id]), { timeout: 3_000 });
  await vi.advanceTimersByTimeAsync(1_100);
  await change();
  expect(notices).toEqual([node.id, node.id]);
  return { machine, registry, node, host, events, notices, clock };
};

it('sends a machine no terminal notice once its removal started, even when a request brings it back online, and exactly one once the removal fails', async () => {
  const { machine, registry, node, host, notices } = await followRemovableMachine();
  const held = Promise.withResolvers();
  const remove = vi.spyOn(registry, 'remove').mockImplementationOnce(() => held.promise);
  const controlBefore = machine.control;
  const removal = host.remove(node.id);
  await vi.waitFor(() => expect(remove).toHaveBeenCalled());
  // The hub still holds a token the machine never revoked, so this request finds the machine again.
  (await host.request(node.id, { method: 'GET', path: '/api/session/example', timeoutMs: 1_000 })).body.resume();
  expect(host.liveOf(node.id).reach).toBe('online');
  // The hub keeps following the machine meanwhile, so its other events still arrive.
  await vi.waitFor(() => expect(machine.control).not.toBe(controlBefore), { timeout: 3_000 });
  await vi.advanceTimersByTimeAsync(1_100);
  expect(notices).toEqual([node.id, node.id]);

  // With nothing changed on the machine since, the abandoned removal still tells the browsers to read it again, once.
  held.reject(new Error('disk full'));
  await expect(removal).rejects.toThrow('disk full');
  await vi.waitFor(() => expect(notices).toEqual([node.id, node.id, node.id]), { timeout: 3_000 });
  await vi.advanceTimersByTimeAsync(1_100);
  expect(notices).toEqual([node.id, node.id, node.id]);
});

it('retries a machine when its removal fails with nothing else bringing it back, and tells the browsers once it answers', async () => {
  const { registry, node, host, notices } = await followRemovableMachine();
  await vi.advanceTimersByTimeAsync(1_100);
  expect(notices).toEqual([node.id, node.id, node.id]);
  vi.spyOn(registry, 'remove').mockImplementationOnce(() => Promise.reject(new Error('disk full')));
  await expect(host.remove(node.id)).rejects.toThrow('disk full');
  await vi.waitFor(() => expect(notices).toHaveLength(4), { timeout: 3_000 });
  expect(host.liveOf(node.id).reach).toBe('online');
  await vi.advanceTimersByTimeAsync(1_100);
  expect(notices).toEqual([node.id, node.id, node.id, node.id]);
});

it('sends a removed machine nothing once its removal is written, and its connect notice when the same id is registered again', async () => {
  const { registry, node, host, events, notices, clock } = await followRemovableMachine();
  const saved = await registry.mutate((state) => ({ state, result: structuredClone({ node: state.nodes.find((entry) => entry.id === node.id), credentials: state.credentials[node.id] }) }));
  await expect(host.remove(node.id)).resolves.toMatchObject({ removed: true });
  expect(host.isListed(node.id)).toBe(false);
  await vi.advanceTimersByTimeAsync(1_100);
  expect(notices).toEqual([node.id, node.id]);

  await registry.mutate((state) => ({ state: { ...state, nodes: [...state.nodes, saved.node], credentials: { ...state.credentials, [node.id]: saved.credentials } }, result: null }));
  clock.skew += 3_000;
  await host.retry(node.id);
  await events.follow();
  await vi.waitFor(() => expect(notices).toEqual([node.id, node.id, node.id]), { timeout: 3_000 });
});

it('sends a machine whose final removal failed no terminal notice, stops following it at once, and tells the browsers to read it once it is restored', async () => {
  const { registry, node, host, events, notices, clock } = await followRemovableMachine();
  const markPending = (pending) => registry.mutate((state) => ({ state: { ...state, nodes: state.nodes.map((entry) => (entry.id === node.id ? { ...entry, removal: pending ? 'pending' : undefined } : entry)) }, result: null }));
  // The desktop dropped the machine's last window and asks the hub to finish; the machine refuses the revoke.
  await markPending(true);
  await expect(host.remove(node.id, { pendingOnly: true })).resolves.toEqual({ removed: false, revoked: false });
  await vi.advanceTimersByTimeAsync(1_100);
  expect(notices).toEqual([node.id, node.id]);
  // Its streams stop before the next follow pass, so what changes on it until it is restored comes back with its connect notice.
  await vi.waitFor(() => expect(events.has(node.id)).toBe(false));
  // A preview reloaded meanwhile asks for the machine, which leaves it a state that was never probed.
  host.want(node.id);

  // The desktop adds a window back and asks the hub to link its machines, as it does after any window change.
  await markPending(false);
  clock.skew += 3_000;
  await host.link(node.id);
  await vi.waitFor(() => expect(notices).toEqual([node.id, node.id, node.id]), { timeout: 3_000 });
});

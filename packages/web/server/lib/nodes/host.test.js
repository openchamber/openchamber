import fs from 'node:fs';
import dns from 'node:dns';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';

import { createNodesHost } from './host.js';
import { registerNodesRoutes } from './http.js';
import { createNodeRegistry } from './registry.js';
import { createDesktopWindows } from './windows.js';

const opened = [];
afterEach(async () => {
  for (const close of opened.splice(0)) await close();
});

const startMachine = (serverId, port = 0) => new Promise((resolve) => {
  const authorizations = [];
  const machine = { refuses: false, sockets: 0, healths: 0, held: 0 };
  const server = http.createServer(async (req, res) => {
    req.resume();
    if (req.url === '/api/config/machine-classification/token') machine.classifierHosts.push(req.headers.host);
    if (req.url === '/api/openchamber/node/projects/files') machine.fileHosts.push(req.headers.host);
    if (machine.closes) res.setHeader('connection', 'close');
    if (req.url === '/health') machine.healths += 1;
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
    if (req.url === machine.switches) {
      res.writeHead(101, { connection: 'upgrade', upgrade: 'other' });
      res.end();
      return;
    }
    if (req.url === '/held') {
      machine.held += 1;
      return;
    }
    const body = req.url === '/health' ? { serverId }
      : req.url === '/api/openchamber/node/status' ? { v: 1, serverId, name: 'studio', version: '9.9.9', platform: 'linux', capabilities: [], slots: { total: 1, busy: 0, free: 1 } }
        : req.url === '/api/openchamber/node/projects' ? { projects: machine.projects ?? [], sidebar: machine.sidebar, chatsRoots: machine.chatsRoots } : { ok: true };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  server.on('connection', () => { machine.sockets += 1; });
  server.on('upgrade', (req, socket) => {
    authorizations.push(req.headers.authorization ?? null);
    socket.destroy();
  });
  server.listen(port, '127.0.0.1', () => {
    const stop = () => new Promise((done) => { server.closeAllConnections(); server.close(done); });
    opened.push(stop);
    resolve(Object.assign(machine, { stop, url: `http://127.0.0.1:${server.address().port}`, authorizations, classifierHosts: [], fileHosts: [] }));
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

it('reads the project report again when the machine says a worktree or its sidebar changed', async () => {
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
    const lastWorktrees = machine.projects[0].worktrees;
    machine.projects = [
      { ...project([]), name: 'renamed', worktreesUnread: true },
      { ...project([]), directory: '/srv/other', worktreesUnread: true },
    ];
    host.rereadProjects(node.id);
    await vi.waitFor(() => expect(host.liveOf(node.id).projects).toMatchObject([
      { name: 'renamed', worktrees: lastWorktrees },
      { directory: '/srv/other', worktrees: [] },
    ]));
    machine.sidebar = { sections: [], hiddenSections: ['work'] };
    machine.chatsRoots = ['/home/me/.config/openchamber/chats'];
    host.rereadProjects(node.id);
    await vi.waitFor(() => expect(host.liveOf(node.id).sidebar).toEqual(machine.sidebar));
    expect(host.liveOf(node.id).chatsRoots).toEqual(machine.chatsRoots);
    expect(host.liveOf(node.id).projects[0].worktrees).toEqual(lastWorktrees);
    machine.projects = [project([])];
    host.rereadProjects(node.id);
    await vi.waitFor(() => expect(host.liveOf(node.id).projects).toEqual(machine.projects));
    let changes = 0;
    const stop = host.onChange(() => { changes += 1; });
    machine.chatsRoots = ['/srv/chats'];
    host.rereadProjects(node.id);
    await vi.waitFor(() => expect(host.liveOf(node.id).chatsRoots).toEqual(['/srv/chats']));
    expect(changes).toBeGreaterThan(0);
    stop();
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
    await expect(host.request(node.id, files, { requireSecureRoute: true })).rejects.toMatchObject({ code: 'insecure_route' });
    expect(studio.fileHosts).toEqual([]);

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
    expect(studio.fileHosts).toEqual([new URL(studio.url).host]);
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

it('sends no token to another OpenChamber that took the address between two probes', async () => {
  const studio = await startMachine('srv-studio');
  const registry = createNodeRegistry({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-host-')) });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_hub', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  const ask = () => host.request(node.id, { path: '/api/session', timeoutMs: 5_000 });
  try {
    await host.retry(node.id);
    expect(host.reachOf(node.id)).toBe('online');
    (await ask()).body.resume();
    await studio.stop();
    const stranger = await startMachine('srv-other', Number(new URL(studio.url).port));

    const socket = await host.openSocket(node.id, { pathWithQuery: '/api/terminal', protocols: [], sendOrigin: false }).catch((error) => error);
    expect(stranger.authorizations).toEqual([]);
    expect(socket).toMatchObject({ code: 'server_mismatch' });
    await vi.waitFor(() => expect(host.reachOf(node.id)).toBe('refused'));
    await stranger.stop();
    const back = await startMachine('srv-studio', Number(new URL(studio.url).port));
    await host.retry(node.id);
    expect(host.reachOf(node.id)).toBe('online');
    (await ask()).body.resume();
    expect(back.authorizations.every((sent) => sent === 'Bearer oc_client_hub')).toBe(true);
    await back.stop();
    const second = await startMachine('srv-other', Number(new URL(studio.url).port));
    await vi.waitFor(() => expect(ask()).rejects.toMatchObject({ code: 'server_mismatch' }));
    await vi.waitFor(() => expect(host.reachOf(node.id)).toBe('refused'));
    await host.remove(node.id);
    expect(second.authorizations).toEqual([]);
  } finally {
    host.close();
  }
});

it('checks a machine once per connection and opens no more connections than before', async () => {
  const studio = await startMachine('srv-studio');
  const registry = createNodeRegistry({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-host-')) });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_hub', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  const ask = async () => {
    const answer = await host.request(node.id, { path: '/api/session', timeoutMs: 5_000 });
    for await (const chunk of answer.body) void chunk;
    return answer.status;
  };
  try {
    await host.retry(node.id);
    await ask();
    const { sockets, healths } = studio;
    for (let turn = 0; turn < 5; turn += 1) expect(await ask()).toBe(200);
    expect(studio).toMatchObject({ sockets, healths });
    expect(await Promise.all(Array.from({ length: 40 }, ask))).toEqual(Array.from({ length: 40 }, () => 200));
    expect(studio.sockets).toBeLessThanOrEqual(8);
  } finally {
    host.close();
  }
});

it('fails every waiting request when the machine goes away under load, and reaches it again later', async () => {
  const studio = await startMachine('srv-studio');
  const registry = createNodeRegistry({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-host-')) });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_hub', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  const ask = (path) => host.request(node.id, { path });
  try {
    await host.retry(node.id);
    const held = Array.from({ length: 8 }, () => ask('/held'));
    await vi.waitFor(() => expect(studio.held).toBe(8));
    const waiting = Array.from({ length: 12 }, () => ask('/api/session'));
    const late = host.request(node.id, { path: '/api/session', timeoutMs: 50 });
    await expect(late).rejects.toMatchObject({ name: 'NodeError' });
    const probe = host.retry(node.id);
    await studio.stop();
    const results = await Promise.allSettled([...held, ...waiting]);
    expect(results.map(({ status }) => status)).toEqual(Array.from({ length: 20 }, () => 'rejected'));
    await probe;
    expect(host.reachOf(node.id)).toBe('unreachable');
    const back = await startMachine('srv-studio', Number(new URL(studio.url).port));
    await vi.waitFor(async () => expect((await host.retry(node.id)).reach).toBe('online'), { timeout: 5_000 });
    expect((await ask('/api/session')).status).toBe(200);
    expect(back.authorizations.length).toBeGreaterThan(0);
  } finally {
    host.close();
  }
});

it.each(['/health', '/api/session'])('fails a request when a machine switches protocols on %s', async (switched) => {
  const studio = await startMachine('srv-studio');
  const registry = createNodeRegistry({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-host-')) });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_hub', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  try {
    await host.retry(node.id);
    studio.switches = switched;
    if (switched === '/health') expect((await host.retry(node.id)).reach).toBe('unreachable');
    else for (let turn = 0; turn < 9; turn += 1) await expect(host.request(node.id, { path: switched })).rejects.toMatchObject({ name: 'NodeError' });
  } finally {
    host.close();
  }
});

it('reaches a machine that closes the connection after each answer', async () => {
  const studio = await startMachine('srv-studio');
  studio.closes = true;
  const registry = createNodeRegistry({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-host-')) });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: studio.url }], clientId: 'hub', token: 'oc_client_hub', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  try {
    await host.retry(node.id);
    expect((await host.request(node.id, { path: '/api/session', timeoutMs: 5_000 })).status).toBe(200);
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

it('invalidates cached known machines immediately when setAgents, setAuto, setShowInSidebar, or rename runs', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-known-cache-'));
  const registry = createNodeRegistry({ directory });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'pairing', routes: [{ kind: 'direct', url: 'http://127.0.0.1:9999' }], clientId: 'hub', token: 'oc_client_hub', last: null });
  const clock = 1_000_000;
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false, now: () => clock });
  try {
    await host.setAgents(node.id, true);
    expect((await host.known()).find((entry) => entry.id === node.id)?.agents).toBe(true);

    await host.setAgents(node.id, false);
    expect((await host.known()).find((entry) => entry.id === node.id)?.agents).toBe(false);

    await host.setAuto(node.id, false);
    expect((await host.known()).find((entry) => entry.id === node.id)?.auto).toBe(false);

    await host.setShowInSidebar(node.id, false);
    expect((await host.known()).find((entry) => entry.id === node.id)?.showInSidebar).toBe(false);

    await host.rename(node.id, 'studio-renamed');
    expect((await host.known()).find((entry) => entry.id === node.id)?.name).toBe('studio-renamed');
  } finally {
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('changes whether a machine shows in the sidebar through the nodes route', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-show-in-sidebar-'));
  const registry = createNodeRegistry({ directory });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv-studio', source: 'pairing', routes: [{ kind: 'direct', url: 'http://127.0.0.1:9999' }], clientId: 'hub', token: 'oc_client_hub', last: null });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false });
  const app = express();
  registerNodesRoutes(app, { express, getHost: () => host });
  try {
    expect((await host.list())[0]?.showInSidebar).toBe(true);
    await request(app).patch(`/api/openchamber/nodes/${node.id}`).send({ showInSidebar: false }).expect(200);
    expect((await host.list())[0]?.showInSidebar).toBe(false);
    await request(app).patch(`/api/openchamber/nodes/${node.id}`).send({ showInSidebar: true }).expect(200);
    expect((await host.list())[0]?.showInSidebar).toBe(true);
  } finally {
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('names a renamed machine by its new name at once, while the list of known machines is cached', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-machine-name-'));
  const registry = createNodeRegistry({ directory });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv', source: 'pairing', routes: [{ kind: 'direct', url: 'http://127.0.0.1:9' }], clientId: 'hub', token: 'oc_client_fixture', last: null });
  // A clock that never moves keeps the host's list of known machines cached for the whole test.
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => false, now: () => 0 });
  try {
    await host.known();
    await host.rename(node.id, 'Workshop');

    expect(await host.nameOf(node.id)).toBe('Workshop');
    expect(await host.nameOf('0123456789ab')).toBe('');
  } finally {
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('names no machine while remote machines are blocked', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-machine-name-blocked-'));
  const registry = createNodeRegistry({ directory });
  const { node } = await registry.add({ name: 'studio', serverId: 'srv', source: 'pairing', routes: [{ kind: 'direct', url: 'http://127.0.0.1:9' }], clientId: 'hub', token: 'oc_client_fixture', last: null });
  let blocked = false;
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'hub', label: 'hub', version: '1' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '1', platform: 'test' }, relay: fakeRelay, isBlocked: () => blocked });
  try {
    expect(await host.nameOf(node.id)).toBe('studio');
    blocked = true;
    expect(await host.nameOf(node.id)).toBe('');
  } finally {
    host.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

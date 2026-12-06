import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { afterEach, expect, it } from 'vitest';

import { createNodesHost } from './host.js';
import { createNodeRegistry } from './registry.js';

const opened = [];
afterEach(async () => {
  for (const close of opened.splice(0)) await close();
});

const startMachine = (serverId) => new Promise((resolve) => {
  const authorizations = [];
  const machine = { refuses: false };
  const server = http.createServer((req, res) => {
    req.resume();
    if (req.url !== '/health') authorizations.push(req.headers.authorization ?? null);
    if (machine.refuses && req.url !== '/health') return res.writeHead(401).end('{}');
    const body = req.url === '/health' ? { serverId }
      : req.url === '/api/openchamber/node/status' ? { v: 1, serverId, name: 'studio', version: '9.9.9', platform: 'linux', capabilities: [], slots: { total: 1, busy: 0, free: 1 } }
        : req.url === '/api/openchamber/node/projects' ? { projects: [] } : { ok: true };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1', () => {
    opened.push(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }));
    resolve(Object.assign(machine, { url: `http://127.0.0.1:${server.address().port}`, authorizations }));
  });
});

const fakeRelay = { allows: () => false, connection: () => { throw new Error('no relay'); }, wake: () => undefined, retire: () => undefined, close: () => undefined };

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

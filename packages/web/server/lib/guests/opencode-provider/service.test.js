import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';

import { GUEST_REQUEST_RESPONSE_MAX } from '@openchamber/sdk';
import { inspectGuestPackage, listInstalledGuests } from '../catalog.js';
import { effectiveGrants, guestGrantScope } from '../grant-scope.js';
import { readExtensionStore, setCapabilityGrants, writeExtensionStore } from '../persist.js';
import { configureGuestOpenCodeProvider, guestIdOfServiceToken, proxyGuestServiceRequest, stopAllGuestServices, stopGuestService } from '../service.js';
import { createGuestOpenCodeProvider } from './index.js';

const cleanups = [];
afterEach(async () => {
  await stopAllGuestServices();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

test('a service receives a native connection for its process lifetime, approval survives reload, and stop revokes it', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-opencode-provider-'));
  cleanups.push(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, 'service.mjs'), `
import http from 'node:http';
const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
http.createServer(async (req, res) => {
  if (req.headers.authorization !== 'Bearer ' + token) return res.writeHead(401).end();
  if (req.url === '/health') return res.end('{}');
  if (req.url === '/connection') return res.end(JSON.stringify({ url: process.env.OPENCHAMBER_OPENCODE_URL, callback: process.env.OPENCHAMBER_HOST_CALLBACK_URL, token }));
  const answer = await fetch(process.env.OPENCHAMBER_OPENCODE_URL + '/api/session', { headers: { authorization: 'Bearer ' + token } });
  res.writeHead(answer.status).end(await answer.text());
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`);
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ version: '1.0.0', openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'reader', name: 'Reader', icon: 'window' },
    service: { entry: 'service.mjs', runtime: 'host', provides: ['opencode'] },
  } } }));
  const parsed = await inspectGuestPackage(dir);
  expect(parsed.ok).toBe(true);
  const guest = parsed.guest;
  const persistPath = path.join(dir, 'extensions.json');
  const scope = guestGrantScope(guest);
  await setCapabilityGrants('reader', persistPath, ['service', 'opencode'], scope);
  const reloaded = await readExtensionStore(persistPath);
  const granted = effectiveGrants(reloaded.capabilityGrants.reader, reloaded.capabilityScopes.reader, scope);
  expect(granted).toEqual(['service', 'opencode']);
  const server = http.createServer((_req, res) => res.end('{"data":[]}'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const provider = createGuestOpenCodeProvider({
    currentGuest: async () => ({ ...guest, capabilityGrants: granted }),
    buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${server.address().port}${requestPath}`,
    getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic upstream-only' }),
  });
  configureGuestOpenCodeProvider(provider);
  const request = (requestPath) => proxyGuestServiceRequest({
    guestId: 'reader', packageRoot: dir, service: guest.service, granted, persistPath, method: 'GET', path: requestPath,
  });
  const connection = JSON.parse((await request('/connection')).body);
  expect(connection.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(connection.token).not.toBe('upstream-only');
  expect(connection.callback).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(guestIdOfServiceToken(connection.token)).toBe('reader');
  // Ending a panel call leaves the approved process connection usable.
  expect((await fetch(`${connection.url}/api/session`, { headers: { Authorization: `Bearer ${connection.token}` } })).status).toBe(200);
  expect((await request('/query')).status).toBe(200);
  await stopGuestService('reader');
  expect(guestIdOfServiceToken(connection.token)).toBeNull();
  expect((await fetch(`${connection.url}/api/session`, { headers: { Authorization: `Bearer ${connection.token}` } })).status).toBe(403);
});

test('a spawned service with real catalog lookup receives large sanitized session pages and clean 502 over the cap', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-opencode-provider-large-'));
  cleanups.push(() => fs.rm(dir, { recursive: true, force: true }));
  const pkgDir = path.join(dir, 'pkg');
  await fs.mkdir(pkgDir, { recursive: true });
  await fs.writeFile(path.join(pkgDir, 'service.mjs'), `
import http from 'node:http';
const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
http.createServer(async (req, res) => {
  if (req.headers.authorization !== 'Bearer ' + token) return res.writeHead(401).end();
  if (req.url === '/health') return res.end('{}');
  const upstreamPath = req.url === '/large-sessions'
    ? '/api/session?limit=500'
    : '/api/session/ses_big/message';
  const answer = await fetch(process.env.OPENCHAMBER_OPENCODE_URL + upstreamPath, { headers: { authorization: 'Bearer ' + token } });
  const text = await answer.text();
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: answer.status, body: JSON.parse(text) }));
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`);
  await fs.writeFile(path.join(pkgDir, 'package.json'), JSON.stringify({ version: '1.0.0', openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'timeline', name: 'Timeline', icon: 'window' },
    service: { entry: 'service.mjs', runtime: 'host', provides: ['opencode'] },
  } } }));
  const realPkgDir = await fs.realpath(pkgDir);
  const parsed = await inspectGuestPackage(realPkgDir);
  expect(parsed.ok).toBe(true);
  const guest = parsed.guest;
  const persistPath = path.join(dir, 'extensions.json');
  const scope = guestGrantScope(guest);
  await writeExtensionStore(persistPath, { paths: [realPkgDir], installedIds: { [realPkgDir]: 'timeline' }, sources: {} });
  await setCapabilityGrants('timeline', persistPath, ['service', 'opencode'], scope, realPkgDir);

  const rawLargeSessions = JSON.stringify({
    data: Array.from({ length: 500 }, (_, index) => {
      const item = {
        id: `ses_${String(index).padStart(4, '0')}`,
        title: `Session ${index}`,
        permissions: [{ action: 'edit', resource: '*', effect: 'allow' }],
      };
      if (index === 250) {
        item.revert = {
          messageID: 'msg_1',
          snapshot: 'snap_1',
          files: [{ file: 'big.diff', patch: 'x'.repeat(GUEST_REQUEST_RESPONSE_MAX + 500_000), additions: 1, deletions: 0, status: 'modified' }],
        };
      }
      return item;
    }),
  });
  expect(Buffer.byteLength(rawLargeSessions)).toBeGreaterThan(GUEST_REQUEST_RESPONSE_MAX);

  const upstream = http.createServer((req, res) => {
    if (req.url === '/api/session?limit=500') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(rawLargeSessions);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'msg_1', text: 'y'.repeat(GUEST_REQUEST_RESPONSE_MAX + 100) }] }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  cleanups.push(async () => {
    upstream.closeAllConnections();
    await new Promise((resolve) => upstream.close(resolve));
  });

  const provider = createGuestOpenCodeProvider({
    currentGuest: async (guestId) => (await listInstalledGuests({ persistPath })).find((entry) => entry.id === guestId) ?? null,
    buildOpenCodeUrl: (requestPath) => `http://127.0.0.1:${upstream.address().port}${requestPath}`,
    getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic upstream-only' }),
  });
  cleanups.push(() => provider.stop());
  configureGuestOpenCodeProvider(provider);

  const request = (requestPath) => proxyGuestServiceRequest({
    guestId: 'timeline', packageRoot: realPkgDir, service: guest.service, granted: ['service', 'opencode'], persistPath, method: 'GET', path: requestPath,
  });

  const large = JSON.parse((await request('/large-sessions')).body);
  expect(large.status).toBe(200);
  expect(large.body.data).toHaveLength(500);
  expect(large.body.data[250].revert).toEqual({ messageID: 'msg_1' });
  expect(large.body.data[250].permissions).toBeUndefined();

  const oversized = JSON.parse((await request('/oversized-messages')).body);
  expect(oversized.status).toBe(502);
  expect(oversized.body.error.code).toBe('RESPONSE_TOO_LARGE');

  await stopGuestService('timeline');
});

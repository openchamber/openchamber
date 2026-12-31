import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const types = await load('tunnels/types');
const { createTunnelAuth } = await load('tunnels/tunnel-auth');
const { createTunnelWiringRuntime } = await load('tunnels/tunnel-wiring-runtime');
const { createTunnelProviderRegistry } = await load('tunnels/registry');
const { cloudflareTunnelProviderCapabilities } = await load('tunnels/providers/cloudflare');
const { rememberRequestAccount, requestAccountOf } = await load('client-auth/client-connections');
const app = express();
const account = { accountId: 'test', browserDeviceId: 'client', accessEpoch: 1 };
const auth = createTunnelAuth();
const events = [];
let current = null;
let runtime;
let host;
let allowed = true;
let unbind;
auth.setAccountAuthorizer(value => allowed && value.accountId === account.accountId && value.accessEpoch === account.accessEpoch);
app.use(express.json());
app.use((req, _res, next) => {
  if (req.path.endsWith('/start')) rememberRequestAccount(req, account);
  next();
});
const provider = {
  id: 'cloudflare', capabilities: cloudflareTunnelProviderCapabilities,
  checkAvailability: async () => ({ available: true }),
  diagnose: async input => {
    assert.equal(input.hostname, 'site.test');
    assert.equal(input.token, 'fixture');
    assert.equal(input.tokenProvided, true);
    return { providerChecks: [], modes: [] };
  },
  async start(request, context) {
    events.push([request.mode, context.activePort]);
    return { mode: request.mode, getPublicUrl: () => `https://${request.hostname}`, stop() { events.push('stop'); } };
  },
  resolvePublicUrl: active => active?.getPublicUrl() ?? null,
};
const wiring = createTunnelWiringRuntime({
  ...types, crypto, URL, tunnelAuthController: auth, tunnelProviderRegistry: createTunnelProviderRegistry([provider]),
  getActiveTunnelController: () => current, setActiveTunnelController: value => { current = value; },
  readSettingsFromDiskMigrated: async () => ({ tunnelProvider: 'cloudflare', tunnelBootstrapTtlMs: null }),
  readManagedRemoteTunnelConfigFromDisk: async () => ({ tunnels: [] }),
  normalizeManagedRemoteTunnelHostname: value => value?.trim().toLowerCase(),
  normalizeTunnelBootstrapTtlMs: value => value ?? 60000, normalizeTunnelSessionTtlMs: value => value ?? 120000,
  resolveManagedRemoteTunnelToken: async () => '', upsertManagedRemoteTunnelToken: async row => events.push(row.hostname),
  getRuntimeManagedRemoteTunnelHostname: () => host, setRuntimeManagedRemoteTunnelHostname: value => { host = value; },
  getRuntimeManagedRemoteTunnelToken: () => runtime ?? '', setRuntimeManagedRemoteTunnelToken: value => { runtime = value; },
}).initialize(app, 3000, true);
wiring.setActivePort(4800);
app.post('/exchange', (req, res) => res.json(auth.exchangeBootstrapToken({ req, res, token: req.body.token, sessionTtlMs: 60000 })));
app.get('/session', auth.requireTunnelSession, (req, res) => {
  unbind = auth.bindTunnelSession(req, () => events.push('closed'));
  res.json(requestAccountOf(req));
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (path, body, cookie) => fetch(url + path, { method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', cookie: cookie || '' }, body: JSON.stringify(body) });
  const route = async (path, body) => (await call('/api/openchamber/tunnel/' + path, body)).json();
  assert.equal((await route('status')).active, false);
  assert.equal((await route('doctor?hostname=site.test', { tunnelToken: ' fixture ', tunnelTokenProvided: true })).ok, true);
  const start = () => route('start', { mode: 'managed-remote', hostname: 'site.test', token: 'fixture' });
  const first = await start();
  assert.equal(first.localPort, 4800);
  assert.equal((await route('status')).hasBootstrapToken, true);
  const token = new URL(first.connectUrl).searchParams.get('t');
  const result = await call('/exchange', { token });
  assert.equal((await result.json()).ok, true);
  const cookie = result.headers.get('set-cookie').split(';')[0];
  assert.equal((await route('status')).hasBootstrapToken, false);
  assert.deepEqual(await (await call('/session', undefined, cookie)).json(), account);
  allowed = false;
  assert.equal((await call('/session', undefined, cookie)).status, 401);
  assert.equal((await start()).replacedTunnel, false);
  assert.equal((await route('start', { mode: 'managed-local', hostname: 'local.test' })).invalidatedSessionCount, 1);
  assert.equal((await route('status')).activeSessions[0].inactiveReason, 'tunnel-revoked');
  assert.equal((await route('stop', {})).revokedBootstrapCount, 1);
  assert.equal(events.filter(x => x === 'closed').length, 1);
  console.log(JSON.stringify(events));
} finally {
  unbind?.();
  server.close();
  server.closeAllConnections();
}

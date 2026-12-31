import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';

const root = await mkdtemp(join(tmpdir(), 'quota-routes-'));
Object.assign(process.env, { HOME: root, OPENCHAMBER_DATA_DIR: root, XDG_CONFIG_HOME: root });
Date.now = () => Date.UTC(2026, 8, 7, 12);
const server = resolve(process.argv[2]);
const load = name => import(pathToFileURL(join(server, `lib/${name}.js`)));
const express = createRequire(resolve(process.argv[3] ?? server, 'consumer.cjs'))('express');
const [api, providers, registry, routes, auth, origin, errors] = await Promise.all([
  'quota/index', 'quota/providers/index', 'quota/extension-registry', 'quota/routes', 'opencode/auth',
  'upstreams/own-origin', 'quota/route-error',
].map(load));
auth.configureOpenCodeCredentials({ list: async () => [] });
assert.equal(api.attachExtensionQuotaProvider, registry.attachExtensionQuotaProvider);
assert.equal(api.fetchQuotaForProvider, providers.fetchQuotaForProvider);
const id = 'ext-meter';
let reads = 0;
const failure = new errors.QuotaRouteError(502, 'INVALID', 'broken');
api.attachExtensionQuotaProvider({ providerId: id, providerName: 'Meter', guestId: 'meter', providers: [], icon: 'gauge',
  isConfigured: () => true, fetchQuota: async () => { reads++; throw failure; } });
const one = api.fetchQuotaForProvider(id);
assert.equal(api.fetchQuotaForProvider(id), one);
await assert.rejects(one, error => error === failure);
assert.equal(reads, 1);
const list = api.listUsagePageProviders();
assert.equal(list.at(-1).providerId, id);
assert(!list.some(row => row.providerId === 'github-copilot-addon'));
assert((await api.listConfiguredQuotaProviders()).includes(id));
console.log(JSON.stringify(list));
const app = express();
app.use((req, _res, next) => {
  if (req.headers['x-test-hub']) origin.markHubRequest(req, 'peer');
  next();
});
routes.registerQuotaRoutes(app, { getQuotaProviders: async () => api });
const http = app.listen(0, '127.0.0.1');
try {
  await once(http, 'listening');
  const request = async (path, status, method = 'GET', body, headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${http.address().port}/api/quota/${path}`, { method,
      headers: body ? { 'Content-Type': 'application/json', ...headers } : headers, body: body && JSON.stringify(body) });
    const value = await response.json();
    assert.equal(response.status, status, `${path}: ${JSON.stringify(value)}`);
    console.log(JSON.stringify([path, status, response.headers.get('cache-control'), value]));
  };
  await request('providers', 200);
  await request('extensions', 200);
  await request(id, 502);
  await request('constructor', 200);
  await request('accounts/readable?providers=claude,codex', 200);
  await request('accounts/usage?providers=claude&refresh=0', 400);
  await request('credentials/cursor', 403, 'GET', undefined, { 'x-test-hub': '1' });
  await request('credentials/cursor', 200);
  await request('credentials/toString', 404);
  await request('credentials/cursor', 400, 'PUT', {});
  await request('credentials/cursor/validate', 404, 'POST');
  await request('credentials/zenmux/import', 404, 'POST');
  await request('credentials/cursor', 200, 'DELETE');
  await request('zai/gift-reset/use', 400, 'POST', { resetType: 'invalid' });
  await request('unknown/limit-resets', 404);
  await request('codex/limit-reset/use', 415, 'POST');
  await request('codex/limit-reset/use', 400, 'POST', { kind: 'session', account: 'demo' });
  await request('codex/limit-reset/use', 400, 'POST', { kind: 'general', account: 'demo' });
  assert(api.detachExtensionQuotaProvider(id));
} finally {
  http.close();
  await rm(root, { recursive: true, force: true });
}

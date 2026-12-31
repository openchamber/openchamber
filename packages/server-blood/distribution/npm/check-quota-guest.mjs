import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const [api, registry, manager, errors, service, persist] = await Promise.all([
  'quota/extension-quota', 'quota/extension-registry', 'quota/extension-quotas', 'quota/route-error',
  'guests/service', 'guests/persist',
].map(load));
const root = await mkdtemp(join(tmpdir(), 'quota-guest-'));
const persistPath = persist.extensionsPersistPath(root);
const guest = { id: 'meter', name: 'Meter', icon: 'gauge', packageRoot: root, enabled: true,
  quota: { providers: ['demo'] }, capabilityGrants: ['service'],
  service: { entry: 'meter.mjs', runtime: 'host', provides: ['quota'] } };
const auth = { demo: { type: 'api', key: 'sample', label: 'private' }, unlisted: { type: 'api', key: 'other' } };
const expected = { demo: { type: 'api', key: 'sample' } };
const answer = { ok: true, data: { ok: true, configured: true, usage: {
  windows: { quota: { usedPercent: 12, value: { kind: 'requests', count: 15 } } },
  models: { example: { windows: { monthly: { usedPercent: 51 } } } },
} } };
try {
  assert(api.isQuotaGuest(guest));
  assert(!api.isQuotaGuest({ ...guest, enabled: false }));
  assert.deepEqual(api.pickCredentials(auth, ['demo', 'toString']), expected);
  const entry = `
    import { createServer } from 'node:http';
    createServer(async (req, res) => {
      if (req.url === '/health') return res.end();
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const request = JSON.parse(raw);
      if (request.method !== 'usage.read' || request.provider !== 'ext-meter' ||
          JSON.stringify(request.input.credentials) !== ${JSON.stringify(JSON.stringify(expected))}) {
        return res.writeHead(400).end();
      }
      res.end(${JSON.stringify(JSON.stringify(answer))});
    }).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');`;
  await writeFile(join(root, 'meter.mjs'), entry);
  await persist.writeExtensionStore(persistPath, { paths: [] });
  service.beginGuestServiceHostWithDeferredSweep({ registryDir: join(root, 'registry'),
    readSettings: async () => ({}) })(new AbortController().signal);
  let live = guest;
  let changes = 0;
  const shared = { currentGuest: async () => live, readCredentials: async () => auth, persistPath };
  const host = manager.createExtensionQuotaProviders({ ...shared, emitChanged: () => { changes++; },
    loadRegistry: async () => registry, listGuests: async () => [live] });
  await Promise.all([host.reconcile(), host.reconcile()]);
  assert.equal(changes, 1);
  const provider = registry.extensionQuotaProvider('ext-meter');
  assert(Object.isFrozen(provider));
  assert(provider.isConfigured(auth));
  const result = await provider.fetchQuota();
  assert.equal(result.ok, true, result.error);
  assert.equal(result.usage.models.example.windows.monthly.usedPercent, 51);
  assert(service.readServicePid('meter') > 0);
  const broken = api.createExtensionQuotaProvider({ ...shared, guest, contribution: guest.quota,
    reconcile: host.reconcile, proxy: async () => ({ status: 200, body: 'invalid' }) });
  await assert.rejects(broken.fetchQuota(), error => error instanceof errors.QuotaRouteError &&
    error.status === 502 && error.code === 'MALFORMED_PROVIDER_RESPONSE');
  live = { ...guest, capabilityGrants: [] };
  const withdrawn = await provider.fetchQuota();
  await host.deactivated();
  assert.equal(changes, 2);
  assert.equal(registry.extensionQuotaProvider('ext-meter'), null);
  console.log(JSON.stringify({ usage: result.usage, changes, error: withdrawn.error }));
} finally {
  service.beginGuestServiceShutdown();
  await service.stopAllGuestServices();
  await rm(root, { recursive: true, force: true });
}

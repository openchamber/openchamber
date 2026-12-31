import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = mkdtempSync(join(tmpdir(), 'quota-store-'));
process.env.OPENCHAMBER_DATA_DIR = root;
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/quota/${name}.js`)));
try {
  const [store, managed, registry, markers, labels, display, errors] = await Promise.all([
    'credentials/store', 'credentials/providers', 'extension-registry', 'utils/account-marker',
    'utils/labels', 'usage-display-settings', 'route-error',
  ].map(load));
  const folder = join(root, 'quota');
  const path = join(folder, 'cursor.json');
  const cursor = { accessToken: ' local ', refreshToken: ' other ' };
  const status = managed.writeManagedCredential('cursor', cursor);
  assert.equal(status.hasRefreshToken, true);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const original = readFileSync(path, 'utf8');
  assert.throws(() => store.writeQuotaCredential('cursor', { bad: 2n }), TypeError);
  assert.equal(readFileSync(path, 'utf8'), original);
  assert.deepEqual(readdirSync(folder), ['cursor.json']);
  const sentinel = {};
  assert.equal(store.readQuotaCredential('cursor', value => {
    assert.deepEqual(value, { accessToken: 'local', refreshToken: 'other' });
    return sentinel;
  }), sentinel);
  assert.throws(() => store.writeQuotaCredential('../cursor', cursor), /Unsupported credential provider/);
  assert.throws(() => managed.writeManagedCredential('exe-dev', { usageToken: 'x\ny' }), /Invalid credential/);
  assert.equal(managed.normalizers.zenmux([]), null);
  managed.deleteManagedCredential('cursor');
  managed.deleteManagedCredential('cursor');
  assert.equal(managed.readManagedCredential('cursor'), null);
  mkdirSync(join(folder, 'ollama-cloud'));
  for (const id of ['ollama-cloud', 'opencode-go']) writeFileSync(join(folder, `${id}.json`), '{}');
  store.deleteLegacyOllamaCloudCredential();
  store.deleteLegacyOpenCodeGoCredential();
  assert.deepEqual(readdirSync(folder), []);
  assert(!existsSync(path));
  assert.equal(markers.claudeAccountMarkerOf(cursor), markers.claudeAccountMarkerOf({ ...cursor }));
  assert.notEqual(markers.claudeAccountMarkerOf(cursor), markers.codexAccountMarkerOf(cursor));
  assert.match(markers.codexAccountMarkerOf(cursor), /^[a-f0-9]{32}$/);
  assert.throws(() => registry.attachExtensionQuotaProvider({ providerId: 'native' }), /not an extension provider id/);
  const extension = { providerId: 'ext-demo', providerName: 'Demo', guestId: 'demo', providers: ['a'] };
  registry.attachExtensionQuotaProvider(extension);
  assert.equal(registry.extensionQuotaProvider('ext-demo'), extension);
  assert.equal(registry.extensionQuotaProviderEntries()[0][1], extension);
  const [summary] = registry.listExtensionQuotaProviders();
  assert.notEqual(summary.providers, extension.providers);
  assert(registry.detachExtensionQuotaProvider('ext-demo'));
  assert.equal(registry.extensionQuotaProvider('ext-demo'), null);
  assert.throws(() => labels.lowerCaseLabel({}, 'label'), { name: 'TypeError', message: 'label.toLowerCase is not a function' });
  const error = new errors.QuotaRouteError(403, 'denied', 'denied');
  assert(error instanceof Error && error instanceof errors.QuotaRouteError);
  console.log(JSON.stringify({ status, original, summary, error, lower: labels.lowerCaseLabel('ÉX', 'name'),
    display: display.sanitizeUsageDisplaySettings({ usageResetDisplay: 'invalid', usageDisplayMode: 'remaining' }) }));
} finally {
  rmSync(root, { recursive: true, force: true });
}

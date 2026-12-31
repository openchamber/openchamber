import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const file = 'lib/guests/persist.js';
const dir = await mkdtemp(join(tmpdir(), 'guest-store-'));
async function exercise(source) {
  const store = await import(pathToFileURL(source).href);
  const path = store.extensionsPersistPath(dir);
  const root = join(store.guestCopiesDir(path), 'service');
  await mkdir(root, { recursive: true });
  const entry = join(root, 'index.js');
  await writeFile(entry, 'approved');
  const gitSource = { type: 'git', url: 'https://example.org/a.git', ref: null, commit: 'e'.repeat(40) };
  const events = [];
  const stop = store.onExtensionStorePublished((file, origin) => events.push([file, origin]));
  const unwatch = store.onExtensionStoreWrite(file => events.push(file));
  await store.writeExtensionStore(path, {
    paths: [root], installedIds: { [root]: 'svc', missing: 'lost' }, sources: { [root]: 'git', missing: 'zip' },
    gitOrigins: { [root]: { url: gitSource.url, gitIdentityId: ' local ' } },
    portableSources: { [root]: { id: 'svc', source: gitSource } },
    serviceSocketOverrides: { svc: { valid: ' /socket ', empty: ' ', invalid: 'bad\0path' } },
    capabilityGrants: { svc: [] }, capabilityScopes: { svc: {} }, disabledGuests: { removed: true },
  });
  const written = await readFile(path, 'utf8');
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const ids = await store.ensureGuestStorageIds(path, [{ id: 'svc', storedPath: root }, { id: 'lost', storedPath: 'missing' }]);
  assert.deepEqual(Object.keys(ids), ['svc']);
  const guest = { id: 'svc', source: 'git', storageId: ids.svc };
  assert.equal(await store.setGuestNotifyEnabled(path, { ...guest, storageId: 'stale' }, true), false);
  await Promise.all([store.setGuestFolders('svc', path, ['a']), store.setGuestNotifyEnabled(path, guest, true)]);
  await store.setCapabilityGrants('svc', path, ['service', 'inlineWidgets'], {}, root);
  const saved = await store.readExtensionStore(path);
  assert.deepEqual(saved.guestFolders.svc, ['a']);
  assert.equal(saved.notifyEnabledGuests.svc, true);
  saved.importedApprovals = { svc: true };
  const unchanged = await store.withPinnedGuestSource(saved, root, 'svc', gitSource);
  assert.equal(unchanged.capabilityGrants, saved.capabilityGrants);
  await writeFile(entry, 'modified');
  const revoked = await store.withPinnedGuestSource(saved, root, 'svc', gitSource);
  assert.equal(revoked.capabilityGrants.svc, undefined);
  assert.equal(revoked.importedApprovals.svc, undefined);
  assert.equal(unwatch(), true);
  assert.equal(stop(), undefined);
  await writeFile(path, '{invalid');
  await assert.rejects(store.readExtensionStore(path), /Invalid extensions store/);
  return { events, written, grants: saved.capabilityGrants, approval: saved.syncApprovals };
}
try {
  assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(resolve(reference, file)));
  console.log('Concurrent extension store updates, listener order, storage identity and stale approval revocation match');
} finally {
  await rm(dir, { recursive: true, force: true });
}

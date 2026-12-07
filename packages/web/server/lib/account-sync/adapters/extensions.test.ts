import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { findInstalledGuest } from '../../guests/catalog.js';
import { installGuestFromPath, installGuestFromUrl, installGuestFromZipBuffer, uninstallGuest } from '../../guests/install.js';
import { readExtensionStore, setCapabilityGrants } from '../../guests/persist.js';
import { setGuestEnabled } from '../../guests/service.js';
import { guestDataDir } from '../../guests/storage.js';
import { updateGuest } from '../../guests/updates.js';
import { nodeCompression } from '../compression.js';
import { createSyncEngine, type Checkpoint } from '../engine.js';
import { extensionFixture, fixtureGit } from '../test-support/extension.fixture.js';
import { startFakeSyncServer } from '../test-support/fake-sync-server.js';
import { createTestKeys, newSharedKeyring } from '../test-support/test-keys.js';
import { createHttpSyncTransport } from '../transport.js';
import { createExtensionsAdapter } from './extensions.js';

const kind = 'extensions';
const grantScope = { filesystem: ['~/notes/**'] };
let dir: string;
let server: Awaited<ReturnType<typeof startFakeSyncServer>>;
let shared: ReturnType<typeof newSharedKeyring>;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sync-ext-'));
  server = await startFakeSyncServer();
  shared = newSharedKeyring();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await server.close();
  await fs.rm(dir, { recursive: true, force: true });
});

const machine = (name: string, checkpoint?: (point: Checkpoint) => Promise<void>) => {
  const dataDir = path.join(dir, name);
  const file = path.join(dataDir, 'extensions.json');
  const adapter = createExtensionsAdapter({ dataDir });
  const device = `device_${name}_000000000000`;
  const token = server.addDevice(device);
  const engine = createSyncEngine({
    dataDir, adapters: [adapter], keys: createTestKeys(device, shared), compression: nodeCompression,
    transport: createHttpSyncTransport({ baseUrl: server.url, token: async () => token }),
    policy: () => ({ accountSync: true, accountSyncSecrets: false }), kindEnabled: () => true, checkpoint,
  });
  return {
    file, adapter, engine,
    sync: () => engine.syncNamespace(kind),
    guest: (id: string) => findInstalledGuest(id, file),
    approve: async (id: string) => {
      const guest = await findInstalledGuest(id, file);
      if (!guest) throw new Error('Missing fixture extension');
      await setCapabilityGrants(id, file, ['filesystem'], grantScope, guest.packageRoot);
    },
    enable: (id: string, enabled: boolean) => setGuestEnabled(id, file, enabled),
    remove: (id: string) => uninstallGuest(id, file),
  };
};

const install = async (target: ReturnType<typeof machine>, id: string, options?: { origins: boolean }) => {
  const fixture = await extensionFixture(path.join(dir, 'fixture'), id, options);
  expect(await installGuestFromZipBuffer(fixture.bytes, target.file)).toMatchObject({ ok: true, guest: { id } });
  return fixture;
};

const firstKey = async (target: ReturnType<typeof machine>) => {
  const [entry] = (await target.adapter.list()).items;
  if (!entry) throw new Error('Missing fixture sync item');
  return entry.key;
};

it('installs, grants and disables across devices, then disables on remote deletion and preserves data', async () => {
  const a = machine('a');
  const b = machine('b');
  await install(a, 'alpha');
  await a.approve('alpha');
  const key = await firstKey(a);
  await a.sync();
  await b.sync();
  expect(await b.adapter.read(key)).toEqual(await a.adapter.read(key));
  expect(await b.guest('alpha')).toMatchObject({ enabled: true, capabilityGrants: ['filesystem'] });

  await install(b, 'beta');
  await b.sync();
  await a.sync();
  expect(await a.guest('beta')).toMatchObject({ id: 'beta' });
  await a.enable('alpha', false);
  await a.sync();
  await b.sync();
  expect(await b.guest('alpha')).toMatchObject({ enabled: false });
  await b.enable('alpha', true);
  await b.sync();
  await a.sync();
  expect(await a.guest('alpha')).toMatchObject({ enabled: true });

  const kept = guestDataDir(b.file, 'alpha');
  await fs.mkdir(kept, { recursive: true });
  await fs.writeFile(path.join(kept, 'keep'), 'kept on B');
  expect(await a.remove('alpha')).toEqual({ ok: true });
  await a.sync();
  await b.sync();
  expect(await b.guest('alpha')).toMatchObject({ enabled: false });
  expect((await readExtensionStore(b.file)).pendingSyncRemovals).toEqual({ alpha: true });
  expect(await fs.readFile(path.join(kept, 'keep'), 'utf8')).toBe('kept on B');
  await b.sync();
  expect(await a.guest('alpha')).toBeNull();
  expect(await b.remove('beta')).toEqual({ ok: true });
  await b.sync();
  await a.sync();
  expect((await readExtensionStore(a.file)).pendingSyncRemovals).toEqual({ beta: true });
  expect(server.rows(kind).every((row) => row.deleted)).toBe(true);
});

it('merges a grant made after the scan with the incoming disabled field', async () => {
  const a = machine('a');
  let editDuringApply: (() => Promise<void>) | undefined;
  const b = machine('b', async (point) => {
    if (point !== 'apply-journaled' || !editDuringApply) return;
    const edit = editDuringApply;
    editDuringApply = undefined;
    await edit();
  });
  await install(a, 'alpha');
  await a.sync();
  await b.sync();
  await a.enable('alpha', false);
  await a.sync();
  editDuringApply = () => b.approve('alpha');
  await b.sync();
  await a.sync();
  expect(await b.guest('alpha')).toMatchObject({ enabled: false, capabilityGrants: ['filesystem'] });
  expect(await a.guest('alpha')).toMatchObject({ enabled: false, capabilityGrants: ['filesystem'] });
});

it('keeps the canonical approval without granting it on a different package digest', async () => {
  const a = machine('a');
  const b = machine('b');
  await install(a, 'alpha');
  const guest = await a.guest('alpha');
  if (!guest) throw new Error('Missing fixture extension');
  await fs.writeFile(path.join(guest.packageRoot, 'index.html'), '<html>Different digest</html>');
  await a.approve('alpha');
  await a.sync();
  await b.sync();
  expect(await b.guest('alpha')).toMatchObject({ capabilityGrants: [] });
  const key = await firstKey(a);
  expect(await b.adapter.read(key)).toEqual(await a.adapter.read(key));
  await b.sync();
  expect(server.commits()).toBe(1);
});

it('preserves local-only approvals through an account edit and syncs explicit revocations', async () => {
  const a = machine('a');
  const b = machine('b');
  await install(a, 'alpha');
  await a.sync();
  await b.sync();
  await setCapabilityGrants('alpha', b.file, ['filesystem'], grantScope);
  await a.enable('alpha', false);
  await a.sync();
  await b.sync();
  expect(await b.guest('alpha')).toMatchObject({ enabled: false, capabilityGrants: ['filesystem'] });

  await a.approve('alpha');
  await a.sync();
  await b.sync();
  await setCapabilityGrants('alpha', b.file, []);
  await b.sync();
  await a.sync();
  expect(await a.guest('alpha')).toMatchObject({ capabilityGrants: [] });
});

it('does not upload folder installs or delete remote data when the store is malformed', async () => {
  const a = machine('a');
  const b = machine('b');
  const fixture = await install(a, 'alpha');
  const local = await extensionFixture(path.dirname(fixture.root), 'folder-only');
  expect(await installGuestFromPath(local.root, a.file)).toMatchObject({ ok: true });
  expect((await a.adapter.list()).scopes).toEqual([{ id: 'global', complete: true }]);
  await a.sync();
  await b.sync();
  expect(await b.guest('folder-only')).toBeNull();
  await fs.writeFile(a.file, '{');
  await expect(a.adapter.list()).rejects.toThrow('Invalid extensions store');
  await a.sync();
  expect(a.engine.status().namespaces[kind]?.state).toBe('error');
  expect(server.rows(kind)).toHaveLength(1);
  expect(server.rows(kind).some((row) => row.deleted)).toBe(false);
  expect(await b.guest('alpha')).toMatchObject({ id: 'alpha' });
});

it('defers a ZIP blocked by enterprise policy and installs it after the policy allows it', async () => {
  const a = machine('a');
  const b = machine('b');
  await install(a, 'alpha', { origins: true });
  await a.sync();
  vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', 'true');
  await b.sync();
  expect(b.engine.status().namespaces[kind]?.deferred).toEqual([
    expect.objectContaining({ key: await firstKey(a), reason: 'Extension install blocked by enterprise policy' }),
  ]);
  expect(await b.guest('alpha')).toBeNull();
  vi.unstubAllEnvs();
  await b.sync();
  expect(await b.guest('alpha')).toMatchObject({ id: 'alpha' });
});

it('repairs a failed Git pin publication and does not keep an imported grant after a checkout swap', async () => {
  const a = machine('a');
  const b = machine('b');
  const { root } = await extensionFixture(dir, 'git-alpha');
  const url = 'https://example.test/extension.git';
  fixtureGit(root, 'init', '-q', '-b', 'main');
  fixtureGit(root, 'add', '.');
  fixtureGit(root, 'commit', '-qm', 'Pinned extension package');
  vi.stubEnv('GIT_CONFIG_COUNT', '1');
  vi.stubEnv('GIT_CONFIG_KEY_0', `url.file://${root}.insteadOf`);
  vi.stubEnv('GIT_CONFIG_VALUE_0', url);
  expect(await installGuestFromUrl(`${url}#main`, a.file)).toMatchObject({ ok: true });
  await a.approve('git-alpha');
  await a.sync();
  await b.sync();
  const installed = await b.guest('git-alpha');
  if (!installed) throw new Error('Missing fixture extension');
  expect(installed.capabilityGrants).toEqual(['filesystem']);

  await fs.writeFile(path.join(root, 'index.html'), '<html>New commit</html>');
  fixtureGit(root, 'commit', '-qam', 'Change the extension code');
  const head = fixtureGit(root, 'rev-parse', 'HEAD');
  const rename = fs.rename;
  const blockedSwap = vi.spyOn(fs, 'rename').mockImplementation(async (from: Parameters<typeof rename>[0], to: Parameters<typeof rename>[1]) => {
    if (to === installed.packageRoot && path.basename(String(from)).startsWith('.tmp-')) throw new Error('Cannot swap the checkout');
    return rename(from, to);
  });
  try {
    expect(await updateGuest({ guest: installed, origin: installed.gitOrigin, persistPath: b.file })).toEqual({ ok: false, code: 'swap-failed' });
  } finally {
    blockedSwap.mockRestore();
  }
  expect(await b.guest('git-alpha')).toMatchObject({ capabilityGrants: ['filesystem'] });

  let writes = 0;
  const interrupted = vi.spyOn(fs, 'rename').mockImplementation(async (from: Parameters<typeof rename>[0], to: Parameters<typeof rename>[1]) => {
    if (to === b.file && ++writes === 2) throw new Error('Cannot publish the new pin');
    return rename(from, to);
  });
  try {
    expect(await updateGuest({ guest: installed, origin: installed.gitOrigin, persistPath: b.file })).toEqual({ ok: false, code: 'swap-failed' });
  } finally {
    interrupted.mockRestore();
  }
  expect(await b.guest('git-alpha')).toMatchObject({ capabilityGrants: [] });
  expect((await readExtensionStore(b.file)).portableSources?.[installed.packageRoot]).toMatchObject({ source: { commit: head } });
  await b.sync();
  expect(await b.guest('git-alpha')).toMatchObject({ capabilityGrants: [] });
});

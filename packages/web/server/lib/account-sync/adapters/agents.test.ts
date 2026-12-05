import fs from 'node:fs/promises';
import path from 'node:path';

import { expect, it } from 'vitest';

import { startFakeSyncServer } from '../test-support/fake-sync-server.js';
import { newSharedKeyring, createTestKeys } from '../test-support/test-keys.js';
import { writeFixtureFile } from '../test-support/library-fixture.js';
import { libraryAdapterTests } from '../test-support/library-tests.js';
import { createHttpSyncTransport } from '../transport.js';
import { createSyncEngine } from '../engine.js';
import { nodeCompression } from '../compression.js';
import { createAgentCommandAdapters } from './agents-commands.js';

const adapterFor = (root: string) => createAgentCommandAdapters({ openCodeConfigDir: root })[0];

libraryAdapterTests('agents', 'global/fixture.md', (root) => {
  const folder = path.join(root, 'agents');
  const file = path.join(folder, 'fixture.md');
  return {
    adapter: adapterFor(root),
    write: (value) => writeFixtureFile(file, value),
    remove: () => fs.unlink(file),
    failRead: async () => { await fs.rename(folder, `${folder}.saved`); await fs.writeFile(folder, 'unreadable directory'); },
  };
});

it('lists a 6 MB agent as skipped and never uploads it', async () => {
  const root = await fs.mkdtemp(path.join(process.env.TMPDIR ?? '/tmp', 'sync-agent-size-'));
  const server = await startFakeSyncServer();
  try {
    await writeFixtureFile(path.join(root, 'agents', 'large.md'), Buffer.alloc(6_000_000, 'x'));
    const device = 'device_large_000000000';
    const token = server.addDevice(device);
    const engine = createSyncEngine({
      dataDir: root, keys: createTestKeys(device, newSharedKeyring()),
      transport: createHttpSyncTransport({ baseUrl: server.url, token: async () => token }),
      compression: nodeCompression, adapters: [adapterFor(root)],
      policy: () => ({ accountSync: true, accountSyncSecrets: false }), kindEnabled: () => true,
    });
    await engine.syncNamespace('agents');
    expect(engine.status().namespaces.agents?.skipped).toEqual([{ key: 'global/large.md', title: 'global/large.md', reason: 'too-large' }]);
    expect(server.rows('agents')).toEqual([]);
    const file = path.join(root, 'agents', 'linked.md');
    await writeFixtureFile(file, 'previously synced');
    await engine.syncNamespace('agents');
    const moved = path.join(root, 'local.md');
    await fs.rename(file, moved);
    await fs.symlink(moved, file);
    await engine.syncNamespace('agents');
    expect(await adapterFor(root).list()).toMatchObject({ scopes: [{ id: 'global', complete: false }] });
    expect(server.rows('agents')).toMatchObject([{ deleted: false }]);
  } finally {
    await server.close();
    await fs.rm(root, { recursive: true, force: true });
  }
});

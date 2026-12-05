import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeCompression } from './compression.js';
import { exportAccount, exportArchive } from './export.js';
import { startFakeSyncServer, type FakeSyncServer } from './test-support/fake-sync-server.js';
import { createInstance, type SyncInstance } from './test-support/instance.js';
import { createTestKeys, newSharedKeyring, type SharedKeyring } from './test-support/test-keys.js';
import { createHttpSyncTransport } from './transport.js';

let server: FakeSyncServer;
let shared: SharedKeyring;
let roots: string[];

beforeEach(async () => {
  server = await startFakeSyncServer();
  shared = newSharedKeyring();
  roots = [];
});

afterEach(async () => {
  await server.close();
  await Promise.all(roots.map((root) => fs.rm(root, { recursive: true, force: true })));
});

const tempDir = async (name: string) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `oc-export-${name}-`));
  roots.push(root);
  return root;
};

const makeInstance = async (name: string): Promise<SyncInstance> => {
  const root = await tempDir(name);
  const deviceId = `device_${name}_00000000000`;
  const config = { url: server.url, token: server.addDevice(deviceId), deviceId, shared, dataDir: path.join(root, 'data'), folder: path.join(root, 'folder') };
  await fs.mkdir(config.folder, { recursive: true });
  return createInstance(config);
};

describe('account export', () => {
  it('writes what every device synced into one archive a fresh device can produce', async () => {
    const a = await makeInstance('a');
    const b = await makeInstance('b');
    await a.write('p1/from-a.md', '# A wrote this');
    await a.sync();
    await b.sync();
    await b.write('p2/nested/from-b.txt', 'B wrote this');
    await b.remove('p1/from-a.md');
    await b.write('p1/kept.txt', 'kept');
    await b.sync();

    const deviceId = 'device_fresh_0000000000';
    const { files, report } = await exportAccount({
      keys: createTestKeys(deviceId, shared),
      transport: createHttpSyncTransport({ baseUrl: server.url, token: async () => server.addDevice(deviceId) }),
      compression: nodeCompression,
      includeSecrets: false,
    });
    expect(report.namespaces).toEqual([{ namespace: 'sync-test', items: 2, left: null, rejected: 0 }]);

    const out = await tempDir('out');
    const archive = path.join(out, 'export.tar.gz');
    await fs.writeFile(archive, exportArchive(files, report, 'openchamber-export'));
    expect(spawnSync('tar', ['-xzf', archive, '-C', out]).status).toBe(0);
    const folder = path.join(out, 'openchamber-export');
    expect(await fs.readFile(path.join(folder, 'sync-test/p2/nested/from-b.txt'), 'utf8')).toBe('B wrote this');
    expect(await fs.readFile(path.join(folder, 'sync-test/p1/kept.txt'), 'utf8')).toBe('kept');
    await expect(fs.stat(path.join(folder, 'sync-test/p1/from-a.md'))).rejects.toThrow();
    expect(JSON.parse(await fs.readFile(path.join(folder, 'export.json'), 'utf8')).keyspace).toBe(shared.keyspace);
  });
});

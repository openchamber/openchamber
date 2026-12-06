import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gitIdentityIdOf } from '../../project-identity/identity.js';
import { createProjectIdentityRuntime } from '../../project-identity/runtime.js';
import { createProjectIdFromPath } from '../../projects/project-id.js';
import { nodeCompression } from '../compression.js';
import type { ApplyResult, SyncAdapter } from '../contracts.js';
import { createSyncEngine } from '../engine.js';
import { createHttpSyncTransport } from '../transport.js';
import { startFakeSyncServer } from './fake-sync-server.js';
import { createTestKeys, newSharedKeyring } from './test-keys.js';

const remote = { name: 'origin', url: 'example.test/owner/project' };
export const projectScope = gitIdentityIdOf(remote.url, '');

export const createAdapterPair = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sync-stores-'));
  const server = await startFakeSyncServer();
  const keyring = newSharedKeyring();
  const machine = async (name: string, present = true) => {
    const dataDir = path.join(root, name);
    const directory = path.join(dataDir, 'project');
    const projectId = createProjectIdFromPath(directory);
    const deviceId = `device_${name}_00000000000`;
    const projectIdentityRuntime = createProjectIdentityRuntime({
      registryFilePath: path.join(dataDir, 'project-identities.json'), projectsDirPath: path.join(dataDir, 'projects'),
      fsPromises: fs, path, probe: async () => ({
        status: 'resolved', identity: { kind: 'git', id: projectScope, remote, subpath: '' }, gitConfig: null,
      }),
      statGitConfig: async () => null, storageStemOf: (value) => value, adopters: [],
    });
    const addProject = () => projectIdentityRuntime.reconcile([{ id: projectId, path: directory }]);
    const replaceCheckout = async () => {
      const next = path.join(dataDir, 'another-checkout');
      await fs.mkdir(next, { recursive: true });
      await projectIdentityRuntime.reconcile([{ id: createProjectIdFromPath(next), path: next }]);
    };
    await fs.mkdir(directory, { recursive: true });
    if (present) await addProject();
    return { dataDir, deviceId, directory, projectId, projectIdentityRuntime, addProject, replaceCheckout };
  };
  const host = (dataDir: string, deviceId: string, adapter: SyncAdapter) => {
    let beforeApply: (() => Promise<void>) | undefined;
    let now = 100;
    let permitted = true;
    const results: ApplyResult[] = [];
    const token = server.addDevice(deviceId);
    const engine = createSyncEngine({
      dataDir, keys: createTestKeys(deviceId, keyring), compression: nodeCompression,
      transport: createHttpSyncTransport({ baseUrl: server.url, token: async () => token }),
      adapters: [{
        ...adapter,
        async apply(ops) {
          const batch = await adapter.apply(ops);
          results.push(...batch);
          return batch;
        },
      }],
      policy: () => ({ accountSync: permitted, accountSyncSecrets: false }), kindEnabled: () => true,
      now: () => now,
      checkpoint: async (point) => {
        if (point !== 'apply-journaled') return;
        const perform = beforeApply;
        beforeApply = undefined;
        await perform?.();
      },
    });
    return {
      adapter, engine, results,
      sync: () => engine.syncNamespace(adapter.namespace),
      status: () => engine.status().namespaces[adapter.namespace],
      beforeApply(edit: () => Promise<void>) { beforeApply = edit; },
      setClock(value: number) { now = value; },
      blockSync() { permitted = false; },
    };
  };
  return {
    server, machine, host, keyspace: keyring.keyspace,
    async close() {
      await server.close();
      await fs.rm(root, { force: true, recursive: true });
    },
  };
};

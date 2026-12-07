import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, expect } from 'vitest';

import { nodeCompression } from '../compression.js';
import type { SyncAdapter } from '../contracts.js';
import { createSyncEngine, type Checkpoint } from '../engine.js';
import { createObjectCodec } from '../object-codec.js';
import { createHttpSyncTransport } from '../transport.js';
import { startFakeSyncServer, type FakeSyncServer } from './fake-sync-server.js';
import { createTestKeys, newSharedKeyring, type SharedKeyring } from './test-keys.js';

type RoundHooks = { checkpoint?: (point: Checkpoint, namespace: string) => Promise<void> };

export const adapterTest = () => {
  let root: string;
  let server: FakeSyncServer;
  let shared: SharedKeyring;
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sync-adapters-')));
    server = await startFakeSyncServer();
    shared = newSharedKeyring();
  });
  afterEach(async () => {
    await server.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  let time = Date.now();
  const machine = async (name: string) => {
    const dataDir = path.join(root, name);
    const home = path.join(dataDir, 'home');
    await fs.mkdir(home, { recursive: true });
    const deviceId = `device_adapter_${name}_0000`;
    const keys = createTestKeys(deviceId, shared);
    const token = server.addDevice(deviceId);
    const policy = { accountSync: true, accountSyncSecrets: true };
    const hooks: RoundHooks = {};
    const engine = (...adapters: SyncAdapter[]) => createSyncEngine({
      dataDir, keys, adapters, compression: nodeCompression,
      transport: createHttpSyncTransport({ baseUrl: server.url, token: async () => token }),
      policy: () => policy, kindEnabled: () => true, sleep: async () => {},
      now: () => ++time, checkpoint: async (point, namespace) => hooks.checkpoint?.(point, namespace),
    });
    return { dataDir, home, deviceId, incarnation: keys.incarnation, stagingKey: randomBytes(32), engine, policy, hooks };
  };
  const remote = async (namespace: string, key: string) => {
    const codec = createObjectCodec(createTestKeys('device_probe_0000000000', shared), nodeCompression);
    const oid = await codec.oidFor(namespace, key);
    const row = server.rows(namespace).find((candidate) => candidate.oid === oid);
    if (!row?.body) return null;
    return codec.open(namespace, oid, row.body);
  };
  return { machine, remote, server: () => server };
};

export const assertRoundTrip = async (a: SyncAdapter, b: SyncAdapter, key: string) => {
  const { item } = await a.read(key);
  expect(await b.apply([{ type: 'put', key, scope: b.scopeOf(key), item, expectedRevision: null }]))
    .toMatchObject([{ key, result: 'applied' }]);
  const received = await b.read(key);
  expect(received.item).toEqual(item);
  expect(await b.apply([{ type: 'delete', key, scope: b.scopeOf(key), expectedRevision: 'stale-revision' }]))
    .toEqual([{ key, result: 'changed' }]);
  return received;
};

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { fromBase64Url, namespaceDataKey, sealObject, type Keyring } from '@openchamber/account-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeCompression } from './compression.js';
import { createObjectCodec } from './object-codec.js';
import { createCutoverBuilder } from './rotation.js';
import { startFakeSyncServer, type FakeSyncServer } from './test-support/fake-sync-server.js';
import { createInstance, type SyncInstance } from './test-support/instance.js';
import { createTestKeys, newSharedKeyring, rotateSharedKeyring, type SharedKeyring } from './test-support/test-keys.js';
import { createHttpSyncTransport } from './transport.js';

const NAMESPACE = 'sync-test';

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

const makeInstance = async (name: string): Promise<SyncInstance> => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `oc-rotation-${name}-`));
  roots.push(root);
  const deviceId = `device_${name}_00000000000`;
  const config = {
    url: server.url, token: server.addDevice(deviceId), deviceId, shared,
    dataDir: path.join(root, 'data'), folder: path.join(root, 'folder'),
  };
  await fs.mkdir(config.folder, { recursive: true });
  return createInstance(config);
};

const keyringOf = (keys: SharedKeyring): Keyring => ({
  keyspace: keys.keyspace,
  incarnation: keys.incarnation,
  generation: keys.generation,
  idKey: fromBase64Url(keys.idKey),
  keys: new Map(Object.entries(keys.keys).map(([generation, key]) => [Number(generation), fromBase64Url(key)])),
});

/** What the rotating device sends with the rotation, applied the way the backend does: cutover rows land at the new generation. */
const rotate = async (rotatingDevice: string) => {
  const oldGeneration = shared.generation;
  rotateSharedKeyring(shared);
  const transport = createHttpSyncTransport({ baseUrl: server.url, token: async () => server.addDevice(rotatingDevice) });
  const entries = await createCutoverBuilder({ transport, compression: nodeCompression })({
    keyspace: shared.keyspace, incarnation: shared.incarnation, deviceId: rotatingDevice, keyring: keyringOf(shared),
  });
  server.setGeneration(shared.generation);
  for (const entry of entries) {
    const body = entry.cutover.body ? fromBase64Url(entry.cutover.body) : null;
    server.serve(entry.namespace, {
      oid: entry.cutover.oid, version: 0, deleted: false, size: entry.cutover.size, generation: shared.generation,
      body, blobId: entry.cutover.blobId ?? null, writer: rotatingDevice, updatedAt: Date.now(),
    });
  }
  return { entries, oldGeneration };
};

describe('rotation cutover', () => {
  it('keeps objects from before the rotation readable and rejects objects made later with an old key', async () => {
    const a = await makeInstance('a');
    const c = await makeInstance('c');
    await a.write('p1/kept.txt', 'written before the rotation');
    await a.sync();
    await c.sync();
    expect(await c.read('p1/kept.txt')).toBe('written before the rotation');

    const { entries, oldGeneration } = await rotate('device_a_00000000000');
    expect(entries.map((entry) => entry.namespace)).toEqual([NAMESPACE]);

    // A revoked device kept the old key; the server, working with it, serves an object sealed with that key after the cutover.
    const oldKey = fromBase64Url(shared.keys[String(oldGeneration)] ?? '');
    const oid = await createObjectCodec(createTestKeys('device_probe_00000000000', shared), nodeCompression).oidFor(NAMESPACE, 'p1/planted.txt');
    const planted = await sealObject({
      key: await namespaceDataKey(oldKey, shared.keyspace, shared.incarnation, NAMESPACE), generation: oldGeneration,
      address: { keyspace: shared.keyspace, incarnation: shared.incarnation, namespace: NAMESPACE, oid },
      header: { k: 'p1/planted.txt', s: 1, q: 1, t: Date.now(), d: 'device_b_00000000000', del: false, ct: 'application/octet-stream', m: {} },
      body: new TextEncoder().encode('planted'), compress: 'never', pad: false,
    });
    server.serve(NAMESPACE, { oid, version: 0, deleted: false, size: planted.length, generation: oldGeneration, body: planted, blobId: null, writer: 'device_b_00000000000', updatedAt: Date.now() });

    const late = await makeInstance('late');
    for (const instance of [a, c, late]) await instance.sync();

    for (const instance of [a, c]) {
      expect(await instance.read('p1/planted.txt')).toBeNull();
      expect(instance.engine.status().namespaces[NAMESPACE]?.rejected).toContainEqual({ oid, reason: 'not-in-cutover' });
    }
    expect(await late.read('p1/kept.txt')).toBe('written before the rotation');
    expect(await late.read('p1/planted.txt')).toBeNull();

    await rotate('device_c_00000000000');
    const afterNext = await makeInstance('after-next');
    await afterNext.sync();
    expect(await afterNext.read('p1/kept.txt')).toBe('written before the rotation');
    expect(await afterNext.read('p1/planted.txt')).toBeNull();
  });

  it('re-encrypts old objects under the new key, and a device that joins after two rotations reads them', async () => {
    const a = await makeInstance('a');
    await a.write('p1/one.txt', 'one');
    await a.write('p1/two.txt', 'two');
    await a.sync();
    await rotate('device_a_00000000000');
    await a.sync();
    await a.sync();
    const rows = server.rows(NAMESPACE);
    expect(rows.filter((row) => row.generation === shared.generation).length).toBe(3);
    const second = await rotate('device_a_00000000000');
    expect(second.entries.map((entry) => entry.namespace)).toEqual([NAMESPACE]);
    const c = await makeInstance('c');
    await c.sync();
    expect(await c.files()).toEqual({ 'p1/one.txt': 'one', 'p1/two.txt': 'two' });
  });
});

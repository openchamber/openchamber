import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeCompression } from '../compression.js';
import type { ItemBody, SyncAdapter } from '../contracts.js';
import { createSyncEngine } from '../engine.js';
import { startFakeSyncServer } from './fake-sync-server.js';
import { createTestKeys, newSharedKeyring } from './test-keys.js';
import { createHttpSyncTransport } from '../transport.js';

export type LibraryStoreFixture = {
  adapter: SyncAdapter;
  write(value: string): Promise<void>;
  remove(): Promise<void>;
  failRead(): Promise<void>;
};

export const libraryAdapterTests = (namespace: string, key: string, fixture: (root: string) => LibraryStoreFixture) => {
  describe(namespace, () => {
    let root: string;
    let server: Awaited<ReturnType<typeof startFakeSyncServer>>;
    let shared: ReturnType<typeof newSharedKeyring>;
    let time: number;
    beforeEach(async () => {
      root = await fs.mkdtemp(path.join(os.tmpdir(), `sync-${namespace}-`));
      server = await startFakeSyncServer();
      shared = newSharedKeyring();
      time = 100;
    });
    afterEach(async () => {
      await server.close();
      await fs.rm(root, { force: true, recursive: true });
    });

    const make = async (name: string) => {
      const directory = path.join(root, name);
      await fs.mkdir(directory);
      const store = fixture(directory);
      let race: (() => Promise<void>) | undefined;
      const changed: string[] = [];
      const engine = createSyncEngine({
        dataDir: directory,
        keys: createTestKeys(`device_${name}_00000000000`, shared),
        transport: createHttpSyncTransport({ baseUrl: server.url, token: async () => token }),
        compression: nodeCompression,
        adapters: [{
          ...store.adapter,
          async apply(ops) {
            const results = await store.adapter.apply(ops);
            for (const result of results) if (result.result === 'changed') changed.push(result.key);
            return results;
          },
        }],
        policy: () => ({ accountSync: true, accountSyncSecrets: false }),
        kindEnabled: () => true,
        now: () => ++time,
        checkpoint: async (point) => {
          if (point !== 'apply-journaled' || !race) return;
          const edit = race;
          race = undefined;
          await edit();
        },
      });
      const token = server.addDevice(`device_${name}_00000000000`);
      return {
        ...store, changed,
        sync: () => engine.syncNamespace(namespace),
        duringApply: (edit: () => Promise<void>) => { race = edit; },
        status: () => engine.status().namespaces[namespace],
        read: async () => (await store.adapter.read(key)).item,
      };
    };

    const same = (left: ItemBody, right: ItemBody) => {
      expect(left.contentType).toBe(right.contentType);
      expect(left.meta).toEqual(right.meta);
      expect(Buffer.from(left.body).equals(Buffer.from(right.body))).toBe(true);
    };

    it('round-trips canonical creates and edits in both directions and propagates a delete', async () => {
      const a = await make('a');
      const b = await make('b');
      await a.sync();
      await b.sync();
      await a.write('created on a');
      const first = await a.read();
      await a.sync();
      await b.sync();
      same(await b.read(), first);
      await b.write('edited on b');
      const second = await b.read();
      await b.sync();
      await a.sync();
      same(await a.read(), second);
      await a.remove();
      await a.sync();
      await b.sync();
      expect((await b.adapter.list()).items.some((entry) => entry.key === key)).toBe(false);
      await b.write('created on b');
      await b.sync();
      await a.sync();
      same(await a.read(), await b.read());
      await b.remove();
      await b.sync();
      await a.sync();
      expect((await a.adapter.list()).items.some((entry) => entry.key === key)).toBe(false);
      expect(a.status()?.state).toBe('idle');
      expect(b.status()?.state).toBe('idle');
    });

    it('detects an edit under the store writer and reconciles it', async () => {
      const a = await make('a');
      const b = await make('b');
      await b.sync();
      await a.write('initial');
      await a.sync();
      await b.sync();
      await a.write('incoming edit');
      await a.sync();
      let expected: ItemBody | undefined;
      b.duringApply(async () => {
        await b.write('local edit during apply');
        expected = await b.read();
      });
      await b.sync();
      expect(b.changed).toContain(key);
      if (!expected) throw new Error('Expected to edit during apply');
      same(await b.read(), expected);
      await a.sync();
      same(await a.read(), expected);
    });

    it('does not turn a failed store read into a delete', async () => {
      const a = await make('a');
      const b = await make('b');
      await b.sync();
      await a.write('preserve');
      await a.sync();
      await b.sync();
      const expected = await b.read();
      await a.failRead();
      await a.sync();
      expect(a.status()?.state).toBe('error');
      expect(server.rows(namespace).some((row) => row.deleted)).toBe(false);
      await b.sync();
      same(await b.read(), expected);
    });
  });
};

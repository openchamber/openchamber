import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { z } from 'zod';

const input = z.object({
  dataDir: z.string().refine(isAbsolute),
  keyspace: z.string().min(1),
  incarnation: z.string().min(1),
  deviceId: z.string().min(1),
  key: z.string().regex(/^global\/[a-z0-9][a-z0-9_-]{0,79}\.md$/).default('global/note.md'),
  base: z.string().default('common'),
  local: z.string().default('mine'),
  oid: z.string().regex(/^[\w-]{22}$/),
  body: z.string().regex(/^[\w-]+$/),
  digest: z.string().optional(),
  device: z.string().min(1),
  version: z.number().int().positive(),
  q: z.number().int().positive(),
  generation: z.number().int().positive().default(1),
});

async function seed() {
  const { createSyncStateStore, emptyNamespaceState } = await import('../../../web/server/lib/account-sync/state-store.ts');
  const { encodeStoredItem, hashItem } = await import('../../../web/server/lib/account-sync/item-codec.ts');
  const row = input.parse(await Bun.stdin.json());
  const { dataDir, keyspace, deviceId, incarnation, key, oid, version, q, generation, device } = row;
  const envelope = Buffer.from(row.body, 'base64url');
  const digest = createHash('sha256').update(envelope).digest('base64url');
  if (row.digest !== undefined) assert.equal(digest, row.digest);
  const store = createSyncStateStore(dataDir, keyspace);
  const privateDir = async (path: string) => {
    const info = await lstat(path);
    assert.ok(info.isDirectory() && (info.mode & 0o777) === 0o700 && info.uid === process.getuid?.());
  };
  await privateDir(dataDir);
  const sync = join(dataDir, 'account-sync');
  await mkdir(sync, { mode: 0o700, recursive: true });
  await privateDir(sync);
  await mkdir(store.root, { mode: 0o700 });

  const namespace = 'snippets';
  const hashKey = store.newHashKey();
  const item = (text: string) => ({ body: Buffer.from(text), contentType: 'application/octet-stream', meta: {} });
  const base = item(row.base);
  const baseHash = hashItem(hashKey, base);
  const localHash = hashItem(hashKey, item(row.local));
  const remote = { version, q, digest, device, generation, t: 1, deleted: false };
  const state = emptyNamespaceState();
  state.cursor = version;
  state.items[key] = {
    oid, scope: 'global', remote, pendingRemote: remote, baseHash, localHash,
    fingerprint: null, revision: null, status: 'conflict', reason: '1 conflicting region(s)',
    conflictLocalHash: localHash, localT: 2,
  };
  await store.writeEngine({ deviceId, incarnation, hashKey, paused: false, firstSync: { '*': { choice: 'account', at: 1 } } });
  await store.writeBase(namespace, oid, baseHash, encodeStoredItem(base));
  await store.writePending(namespace, oid, envelope);
  await store.writeNamespace(namespace, state);
  assert.equal((await store.readEngine())?.deviceId, deviceId);
  assert.deepEqual((await store.readNamespace(namespace))?.items[key].pendingRemote, remote);
  assert.ok((await store.readPending(namespace, oid))?.equals(envelope));
  console.log(JSON.stringify({ root: store.root, key }));
}

if (process.env.OC_MAIN_PROFILE_BUNDLED === '1') {
  await seed();
} else {
  const root = resolve(import.meta.dir, '../../../..');
  const result = await Bun.build({
    entrypoints: [import.meta.path],
    target: 'bun',
    define: { 'process.env.OC_MAIN_PROFILE_BUNDLED': '"1"' },
    plugins: [{
      name: 'upstream-account-storage',
      setup(build) {
        build.onResolve({ filter: /^@openchamber\/account-core$/ }, () => ({
          path: join(root, 'packages/account-core/src/json.ts'),
        }));
        build.onLoad({ filter: /\/packages\/(web\/server\/lib\/account-sync|account-core\/src)\/.*\.ts$/ }, ({ path }) => ({
          contents: execFileSync('git', ['show', `cc3aa12a9c3dffddcc1dc313845407c6b20800d9:${relative(root, path)}`], { cwd: root }),
          loader: 'ts',
        }));
      },
    }],
  });
  if (!result.success) throw new AggregateError(result.logs);
  assert.equal(result.outputs.length, 1);
  const script = await result.outputs[0].text();
  if (process.argv[2] === '--bundle') {
    await writeFile(process.argv[3], script, { flag: 'wx', mode: 0o600 });
  } else {
    await import(`data:text/javascript;base64,${Buffer.from(script).toString('base64')}`);
  }
}

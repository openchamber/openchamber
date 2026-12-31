import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { createFoldersAdapter } = await load('account-sync/adapters/folders');
const { createSessionFoldersStore } = await load('session-folders/store');
const { jsonItem } = await load('account-sync/adapters/support');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'sync-filing-'));
try {
  const dir = '/checkout/main';
  const store = createSessionFoldersStore({ openchamberDataDir: dataDir, path, fsPromises, now: () => 123 });
  const folder = (id, name, sessionIds, parentId = null) => ({ id, name, sessionIds, parentId, createdAt: 1 });
  await store.importSnapshot(async current => ({ value: true, snapshot: {
    ...current, foldersMap: { [dir]: [folder('z', 'ROOT', ['s']), folder('a', 'Root', ['x']), folder('c', 'Child', ['s', 'y'], 'z')] },
    collapsedFolderIds: ['z'], folderOrder: { [dir]: ['z', 'a', 'c'] },
  } }));
  const adapter = createFoldersAdapter({
    dataDir, sessionFoldersStore: store, deviceId: 'host', sessionIndex: { state: () => 'loading' },
    projectIdentityRuntime: { projectIds: () => [`path_${Buffer.from(dir).toString('base64url')}`], storageIdOf: () => 'scope' },
  }, 'account');
  const listing = await adapter.list();
  assert.deepEqual(listing.incompleteKeys, ['scope/sessions/host']);
  const state = await store.readCurrent();
  assert.deepEqual(state.collapsedFolderIds, ['a']);
  assert.deepEqual(state.foldersMap[dir].map(row => [row.id, row.parentId, row.sessionIds]), [['a', null, ['s', 'x']], ['c', 'a', ['y']]]);
  const { item, revision } = await adapter.read('scope/c');
  const remove = { scope: 'scope', type: 'delete', key: 'scope/c', expectedRevision: revision };
  const report = jsonItem({ machine: { name: 'Guest', serverId: null }, sessions: {} });
  const put = { type: 'put', scope: 'scope', key: 'scope/sessions/guest', expectedRevision: null, item: report };
  const results = await adapter.apply([remove, put, { ...put, key: 'scope/sessions/host' }, { ...put, key: 'scope/sessions/x/y' }]);
  assert.deepEqual(results.map(row => row.result), ['applied', 'applied', 'deferred', 'rejected']);
  assert.deepEqual((await adapter.replicas.read(put.key)).item, report);
  const [restore] = await adapter.apply([{ ...put, key: remove.key, item }]);
  assert.equal(restore.reason, 'folder deleted locally');
  console.log(JSON.stringify({ listing, results, restore }));
} finally {
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}

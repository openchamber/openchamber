import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const file = path.resolve(process.argv[2], 'build/server/lib/session-folders/store.js');
const { createSessionFoldersStore, SessionFoldersError } = await import(pathToFileURL(file));
const root = await fs.mkdtemp(path.join(tmpdir(), 'folder-test-'));
const revisions = [];
const calls = [];
const store = createSessionFoldersStore({ path, fsPromises: fs, openchamberDataDir: root, now: () => 10, onChanged: rev => revisions.push(rev) });
const release = store.subscribe(origin => calls.push(origin));
try {
  assert.deepEqual(await store.readSnapshot(), { version: 1, exists: false });
  const folder = { id: 'b', name: 'folder', parentId: null, createdAt: 1 };
  await Promise.all([
    store.applyChanges([{ type: 'create', scopeKey: 'dir', folder }]),
    store.applyChanges([{ type: 'assign', scopeKey: 'dir', folderId: 'b', sessionIds: ['s'] }]),
  ]);
  const incoming = { ...folder, id: 'a', name: 'FOLDER', sessionIds: ['x'], mergedFolderIds: ['b'] };
  const { snapshot } = await store.mergeWholeCopy({ version: 1, updatedAt: 2, foldersMap: { dir: [incoming] }, collapsedFolderIds: [] });
  assert.deepEqual(snapshot.foldersMap.dir[0].sessionIds, ['s', 'x']);
  assert.equal((await store.readTargetResolver())('dir', 'p', 'b'), 'a');
  const off = store.retainScopes(async scope => scope === 'dir');
  assert.equal((await store.applyChanges([{ type: 'forget-scopes', scopeKeys: ['dir'] }])).changed, false);
  off();
  const first = store.openMachineSessionsCache('one');
  const reports = { dir: {} };
  first.replace(reports);
  assert.equal((await store.readSnapshot()).machineSessions, reports);
  const second = store.openMachineSessionsCache('two');
  first.replace(reports);
  assert.deepEqual(first.read(), {});
  assert.deepEqual(second.read(), {});
  assert.equal((await store.readCurrent()).machineSessions, undefined);
  second.close();
  const value = {};
  const result = await store.importSnapshot(current => ({ snapshot: current, value, afterCommit: () => calls.push('commit') }));
  assert.equal(result, value);
  assert.deepEqual(calls, ['user', 'user', 'user', 'commit']);
  assert.deepEqual(revisions, [10, 11, 12, 13, 14]);
  await fs.writeFile(path.join(root, 'sessions-directories.json'), '{');
  await assert.rejects(store.readSnapshot(), error => error instanceof SessionFoldersError && error.status === 500);
} finally {
  release();
  await fs.rm(root, { force: true, recursive: true });
}
console.log('Folder merge, serialized writes, account isolation, redirect resolution and listener order passed.');

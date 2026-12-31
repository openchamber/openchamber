import assert from 'node:assert/strict';
import path from 'node:path';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(path.resolve(process.argv[2], 'lib', name + '.js')));
const { createSessionFolderActions, normalizeFolderPath, worktreeFolderMemberId } = await load('openchamber-control/session-folders');
const { OpenChamberControlError } = await load('openchamber-control/error');
const { createSessionFoldersStore } = await load('session-folders/store');
for (const [input, output] of [[null, null], [3, null], ['/', '/'], ['///', null], [' c:\\  ', 'C:/'], ['//?/d:////', '//?/d:/'], ['h:\\工程\\', 'H:/工程']]) {
  assert.equal(normalizeFolderPath(input), output);
  assert.equal(worktreeFolderMemberId(input), output && `worktree:${output}`);
}
const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'control-folders-'));
try {
  let count = 0;
  const store = createSessionFoldersStore({ fsPromises, path, openchamberDataDir: root });
  const deps = {
    store, chatsRoot: '/chat', chatRoots: ['/prev'], createId: () => `id${++count}`,
    resolveWorktreeRoot: async dir => dir.startsWith('/tree') ? '/tree' : dir,
    resolveProjectById: async id => id === 'repo' ? '/repo/' : '',
    resolveProjectPath: async dir => dir === '/else' ? dir : '/repo',
    resolveSessionDirectory: async id => ({ a: '/repo', b: '/tree/dir', c: '/prev/one' })[id],
  };
  const { execute, createWithFolder, moveWithFolder } = createSessionFolderActions(deps);
  const fails = (promise, status) => assert.rejects(promise, error => error instanceof OpenChamberControlError && error.statusCode === status);
  await fails(execute('folder.create', { name: ' ', directory: '/repo' }), 400);
  await fails(execute('folder.create', { name: 'a', parentId: 'missing', directory: '/repo' }), 404);
  await fails(execute('folder.list', { projectId: 'missing' }), 404);
  await fails(execute('folder.move', { folder: 'x', sessionId: 'a', directory: '/else' }), 400);
  const created = await execute('folder.create', { name: ' Alpha ', projectId: 'repo' });
  assert.deepEqual(created, { folder: { id: 'id1', name: 'Alpha', parentId: null }, created: true, scopeKey: '/repo' });
  assert.equal((await execute('folder.create', { name: 'ALPHA' }, '/repo')).created, false);
  assert.equal((await execute('folder.move', { folder: 'Alpha', sessionId: 'a' })).folder.id, 'id1');
  const list = await execute('folder.list', { projectId: 'repo' }, '/else', 'a');
  assert.equal(list.folders[0].memberCount, 1);
  assert.deepEqual(list.currentFolder, { id: 'id1', name: 'Alpha' });
  const moved = await execute('folder.move', { folder: 'Branch', sessionId: 'b' });
  assert.deepEqual(moved.target, { kind: 'worktree', memberId: 'worktree:/tree', directory: '/tree' });
  assert.equal((await execute('folder.move', { folder: 'Chat', sessionId: 'c' })).scopeKey, '/chat');
  assert.equal((await execute('folder.list', {}, '/chat/two', 'c')).currentFolder.name, 'Chat');
  const result = { sessionId: 'new', directory: '/repo', nested: {} };
  const params = { input: {}, contextDirectory: '/repo', contextSessionId: 'a', ownWork: false, create: async () => result };
  assert.equal(await createWithFolder({ ...params, ownWork: true }), result);
  assert.equal(await createWithFolder({ ...params, input: { folder: null } }), result);
  const inherited = await createWithFolder(params);
  assert.equal(inherited.nested, result.nested);
  assert.equal(inherited.folder.id, 'id1');
  const movedResult = await moveWithFolder({ input: {}, directory: '/repo', sessionId: 'new', move: async () => ({ worktree: { path: '/fresh' } }) });
  assert.equal(movedResult.folder.id, 'id1');
  assert.deepEqual((await store.readCurrent()).foldersMap['/repo'][0].sessionIds, ['a', 'worktree:/fresh']);
  await execute('folder.create', { name: 'Alpha', parentId: 'id1' }, '/repo');
  await assert.rejects(createWithFolder({ ...params, input: { folder: 'alpha' } }), /Multiple sidebar folders/);
  const broken = createSessionFolderActions({ ...deps, store: { ...store, mutate: async () => { throw new Error('conflict'); } } });
  assert.equal((await broken.createWithFolder({ ...params, input: { folder: 'id1' } })).folderError, 'conflict');
  const error = new Error('create');
  await assert.rejects(createWithFolder({ ...params, create: async () => { throw error; } }), actual => actual === error);
  console.log('control folders: scope, membership, inheritance, mutation, errors and identity passed');
} finally {
  await fsPromises.rm(root, { recursive: true, force: true });
}

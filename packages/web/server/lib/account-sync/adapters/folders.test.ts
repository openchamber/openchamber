import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey } from '@openchamber/account-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSessionFoldersStore } from '../../session-folders/store.js';
import { createAdapterPair, projectScope } from '../test-support/adapter-pair.js';
import { createFoldersAdapter } from './folders.js';

let pair: Awaited<ReturnType<typeof createAdapterPair>>;
beforeEach(async () => { pair = await createAdapterPair(); });
afterEach(async () => { await pair.close(); });

const setup = async (name: string, present = true) => {
  const machine = await pair.machine(name, present);
  const { directory: scopeKey, dataDir, deviceId } = machine;
  const store = createSessionFoldersStore({ fsPromises: fs, path, openchamberDataDir: dataDir });
  const adapter = createFoldersAdapter({ ...machine, sessionFoldersStore: store });
  const host = pair.host(dataDir, deviceId, adapter);
  return {
    ...host, ...machine, store,
    async create(id: string, name: string, sessionId: string, parentId: string | null = null) {
      await store.applyChanges([
        { type: 'create', scopeKey, folder: { id, name, createdAt: 12, parentId } },
        { type: 'assign', scopeKey, folderId: id, sessionIds: [sessionId] },
      ]);
    },
    async rename(folderId: string, name: string) { await store.applyChanges([{ type: 'rename', scopeKey, folderId, name }]); },
    async remove(folderId: string) { await store.applyChanges([{ type: 'delete', scopeKey, folderIds: [folderId] }]); },
    async folders() { return (await store.readCurrent()).foldersMap[scopeKey] ?? []; },
  };
};

it('preserves canonical folder and order items, session provenance and local paths', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await a.create('z-folder', 'First', 'session-a');
  await a.create('a-folder', 'Second', 'session-b');
  const listed = await a.adapter.list();
  expect(listed.scopes).toEqual([{ id: projectScope, complete: true }]);
  const keys = listed.items.map(({ key }) => key);
  expect(keys).toContain(logicalKey(projectScope, 'order'));
  await a.sync();
  await b.sync();
  for (const key of keys) {
    const left = await a.adapter.read(key);
    expect(await b.adapter.read(key)).toEqual(left);
    expect(Buffer.from(left.item.body).toString()).not.toContain(a.directory);
  }
  expect(await b.folders()).toMatchObject([
    { id: 'z-folder', createdAt: 12, sessionSources: { 'session-a': a.deviceId } },
    { id: 'a-folder', createdAt: 12, sessionSources: { 'session-b': a.deviceId } },
  ]);
  await b.rename('z-folder', 'Renamed');
  await b.sync();
  await a.sync();
  expect(await a.folders()).toMatchObject([{ id: 'z-folder', name: 'Renamed' }, { id: 'a-folder' }]);
  await a.remove('z-folder');
  await a.sync();
  await b.sync();
  expect(await b.folders()).toMatchObject([{ id: 'a-folder' }]);
  expect((await b.store.readCurrent()).deletedFolderIds).toHaveProperty('z-folder');
  await b.remove('a-folder');
  await b.sync();
  await a.sync();
  expect(await a.folders()).toEqual([]);
});

it('rescans a moved revision and merges both sides of the edit', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await a.create('folder', 'Inbox', 'original');
  await a.sync();
  await b.sync();
  await a.rename('folder', 'Renamed on A');
  await a.sync();
  b.beforeApply(async () => {
    await b.store.applyChanges([{ type: 'assign', scopeKey: b.directory, folderId: 'folder', sessionIds: ['local-b'] }]);
  });
  await b.sync();
  expect(b.results).toContainEqual({ key: logicalKey(projectScope, 'folder'), result: 'changed' });
  await a.sync();
  for (const machine of [a, b]) {
    expect(await machine.folders()).toMatchObject([{ id: 'folder', name: 'Renamed on A', sessionIds: ['local-b', 'original'] }]);
  }
});

it('joins independently created siblings and keeps their children and chat ids', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await b.sync();
  await a.create('folder-a', 'Inbox', 'sa');
  await b.create('folder-b', ' inbox ', 'sb');
  await b.create('child', 'Nested', 'sc', 'folder-b');
  await a.sync();
  await b.sync();
  await a.sync();
  await b.sync();
  await a.sync();
  for (const machine of [a, b]) {
    const folders = await machine.folders();
    expect(folders).toHaveLength(2);
    expect(folders).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'folder-a', sessionIds: ['sa', 'sb'], sessionSources: { sa: a.deviceId, sb: b.deviceId } }),
      expect.objectContaining({ id: 'child', parentId: 'folder-a', sessionIds: ['sc'] }),
    ]));
  }
  expect(pair.server.rows('folders').filter(({ deleted }) => deleted)).toHaveLength(1);
});

it('holds folders for missing projects and never deletes after a failed store read', async () => {
  const a = await setup('a');
  const b = await setup('b', false);
  await a.create('folder', 'Inbox', 'session');
  await a.sync();
  await b.sync();
  expect(b.status()?.deferred).toContainEqual(expect.objectContaining({ key: logicalKey(projectScope, 'folder'), reason: 'project unavailable' }));
  const changed = vi.fn();
  const stop = b.adapter.watch(changed);
  try {
    await b.addProject();
    expect(changed).toHaveBeenCalledWith();
  } finally { stop(); }
  await b.sync();
  await fs.writeFile(path.join(a.dataDir, 'sessions-directories.json'), '');
  await a.sync();
  expect(a.status()?.state).toBe('error');
  expect(pair.server.rows('folders').every((row) => !row.deleted)).toBe(true);
  expect(await b.folders()).toMatchObject([{ id: 'folder' }]);
});

it('keeps enterprise-blocked folder data on the machine', async () => {
  const a = await setup('a');
  a.blockSync();
  await a.create('folder', 'Private', 'session');
  await a.sync();
  expect(a.status()?.state).toBe('blocked-by-policy');
  expect(pair.server.requests).toEqual([]);
  expect(await a.folders()).toHaveLength(1);
});

it('does not resurrect a folder removed before first sync', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await a.create('old-folder', 'Inbox', 'session');
  await a.sync();
  await b.remove('old-folder');
  await b.sync();
  expect(await b.folders()).toEqual([]);
  expect(b.status()?.deferred).toContainEqual(expect.objectContaining({ key: logicalKey(projectScope, 'old-folder'), reason: 'folder deleted locally' }));
});

it('does not treat a replacement checkout as an empty copy of the account project', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await a.create('folder', 'Inbox', 'session');
  await a.sync();
  await b.sync();
  const stop = a.adapter.watch(() => {});
  try {
    await a.store.applyChanges([{ type: 'forget-scopes', scopeKeys: [a.directory] }]);
    await a.replaceCheckout();
    expect(await a.folders()).toMatchObject([{ id: 'folder' }]);
  } finally { stop(); }
  expect((await a.adapter.list()).scopes).toEqual([]);
  await a.sync();
  await b.sync();
  expect(await b.folders()).toMatchObject([{ id: 'folder' }]);
  expect(pair.server.rows('folders').every((row) => !row.deleted)).toBe(true);
});

it('repairs late references to a merged folder after the duplicate is gone', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await b.sync();
  await a.create('z-folder', 'Inbox', 'a');
  await b.create('a-folder', 'Inbox', 'b');
  await a.sync();
  await b.sync();
  await b.sync();
  expect(await b.folders()).toMatchObject([{ id: 'a-folder', mergedFolderIds: ['z-folder'] }]);
  await a.rename('z-folder', 'Renamed before the merge arrived');
  await a.create('late-child', 'Late child', 'c', 'z-folder');
  await a.sync();
  await b.sync();
  await b.sync();
  await a.sync();
  for (const host of [a, b]) {
    expect(await host.folders()).toHaveLength(2);
    expect(await host.folders()).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'a-folder', name: 'Inbox', sessionIds: ['a', 'b'] })]));
    expect(await host.folders()).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'late-child', parentId: 'a-folder' })]));
    const target = await host.store.readTargetResolver();
    expect(target(host.directory, '', 'z-folder')).toBe('a-folder');
  }
});

it('gives concurrent placements of one session a single destination', async () => {
  const a = await setup('a');
  const b = await setup('b');
  await a.create('source', 'Source', 'moved');
  await a.create('left', 'Left', 'left-chat');
  await a.create('right', 'Right', 'right-chat');
  await a.sync();
  await b.sync();
  await a.store.applyChanges([{ type: 'assign', folderId: 'left', scopeKey: a.directory, sessionIds: ['moved'] }]);
  await b.store.applyChanges([{ type: 'assign', folderId: 'right', scopeKey: b.directory, sessionIds: ['moved'] }]);
  await a.sync();
  await b.sync();
  await b.sync();
  await a.sync();
  for (const host of [a, b]) {
    expect((await host.folders()).filter((folder) => folder.sessionIds.includes('moved')).map(({ id }) => id)).toEqual(['left']);
  }
});

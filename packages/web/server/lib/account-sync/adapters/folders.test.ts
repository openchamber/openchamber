import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey } from '@openchamber/account-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSessionFoldersStore } from '../../session-folders/store.js';
import type { IndexedSession, SessionIndexChange, SessionIndexState } from '../../session-index/index.js';
import { createSyncStateStore } from '../state-store.js';
import { createAdapterPair, projectScope } from '../test-support/adapter-pair.js';
import { createFoldersAdapter } from './folders.js';

type FakeSessionIndex = { state: SessionIndexState; listeners: Set<(change?: SessionIndexChange) => void> };

let pair: Awaited<ReturnType<typeof createAdapterPair>>;
beforeEach(async () => { pair = await createAdapterPair(); });
afterEach(async () => { await pair.close(); });

const setup = async (name: string, present = true) => {
  const machine = await pair.machine(name, present);
  const { directory: scopeKey, dataDir, deviceId } = machine;
  const store = createSessionFoldersStore({ fsPromises: fs, path, openchamberDataDir: dataDir });
  const sessions = new Map<string, IndexedSession>();
  const index: FakeSessionIndex = { state: 'ready', listeners: new Set() };
  const sessionIndex = {
    state: () => index.state,
    entries: () => sessions.values(),
    subscribe: (listener: () => void) => { index.listeners.add(listener); return () => { index.listeners.delete(listener); }; },
  };
  const machineIdentity = async () => ({ name, serverId: `server-${name}` });
  const worktrees = new Set<string>();
  const adapterFor = (keyspace: string) => createFoldersAdapter({
    ...machine, sessionFoldersStore: store, sessionIndex, machineIdentity, projectWorktrees: async () => [...worktrees],
  }, keyspace);
  const host = pair.host(dataDir, deviceId, adapterFor(pair.keyspace));
  return {
    ...host, ...machine, store, index, worktrees, adapterFor,
    session(id: string, title: string, pin: IndexedSession['pin'] = null, archived: number | null = null, directory = machine.directory) {
      const before = sessions.get(id) ?? null;
      const after = {
        id, parentID: null, kind: null, directory, title, created: 1, updated: 1, idle: 1, archived,
        pinned: pin !== null, pin, inWork: false, hidden: false, permissionMode: null, leadDirectory: null,
      };
      sessions.set(id, after);
      for (const listener of index.listeners) listener({ before, after });
    },
    async machineSessions() {
      const snapshot = await store.readSnapshot();
      return snapshot.exists ? snapshot.machineSessions?.[machine.directory] ?? {} : {};
    },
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

it('carries the titles and pins of filed and pinned sessions to the other machines', async () => {
  const a = await setup('a');
  const b = await setup('b');
  a.session('filed', 'Filed on A');
  a.session('pinned', 'Pinned on A', { at: 5, list: null });
  a.session('listed', 'In a pin list', { at: 6, list: 'Later' });
  a.session('archived', 'Archived', { at: 7, list: null }, 9);
  a.session('plain', 'Neither filed nor pinned');
  await a.create('folder', 'Inbox', 'filed');
  await a.sync();
  await b.sync();
  expect(await b.machineSessions()).toEqual({
    [a.deviceId]: {
      machine: { name: 'a', serverId: 'server-a' },
      sessions: {
        filed: { title: 'Filed on A', pin: null },
        pinned: { title: 'Pinned on A', pin: { at: 5, list: null } },
        listed: { title: 'In a pin list', pin: { at: 6, list: 'Later' } },
      },
    },
  });
  b.session('own', 'Pinned on B', { at: 8, list: null });
  await b.sync();
  await a.sync();
  expect(Object.keys(await a.machineSessions())).toEqual([b.deviceId]);
  expect(Object.keys(await b.machineSessions())).toEqual([a.deviceId]);

  a.session('pinned', 'Unpinned on A');
  a.index.state = 'building';
  a.session('filed', 'Renamed while the index builds');
  await a.sync();
  await b.sync();
  expect((await b.machineSessions())[a.deviceId]?.sessions).toHaveProperty('pinned');
  a.index.state = 'ready';
  await a.sync();
  await b.sync();
  expect((await b.machineSessions())[a.deviceId]?.sessions).toEqual({
    filed: { title: 'Renamed while the index builds', pin: null },
    listed: { title: 'In a pin list', pin: { at: 6, list: 'Later' } },
  });
  await a.store.applyChanges([{ type: 'unassign', scopeKey: a.directory, sessionIds: ['filed'] }]);
  a.session('listed', 'Unpinned too');
  await a.sync();
  await b.sync();
  expect(await b.machineSessions()).toEqual({});
});

it('keeps received reports out of uploads after signing out, switching accounts, or resetting storage', async () => {
  const a = await setup('a');
  const b = await setup('b');
  a.session('pinned', 'Filed elsewhere', { at: 1, list: null });
  await a.sync();
  const reportKey = logicalKey(projectScope, 'sessions', a.deviceId);
  const stop = b.adapter.watch(() => {});
  await b.sync();
  expect(await b.machineSessions()).toHaveProperty(a.deviceId);
  expect((await b.adapter.list()).items.map(({ key }) => key)).not.toContain(reportKey);
  await expect(b.adapter.read(reportKey)).rejects.toThrow();
  stop();
  expect(await b.machineSessions()).toEqual({});

  const reopened = pair.host(b.dataDir, b.deviceId, b.adapterFor(pair.keyspace));
  await reopened.sync();
  expect(await b.machineSessions()).toHaveProperty(a.deviceId);
  const another = b.adapterFor('acct:another');
  expect(await b.machineSessions()).toEqual({});
  expect((await another.list()).items).toEqual([]);

  for (const row of pair.server.rows('folders')) pair.server.dropRow('folders', row.oid);
  await fs.rm(createSyncStateStore(b.dataDir, pair.keyspace).root, { recursive: true, force: true });
  const reset = pair.host(b.dataDir, b.deviceId, b.adapterFor(pair.keyspace));
  await reset.sync();
  expect(pair.server.rows('folders')).toEqual([]);
});

it('reports pins from linked worktrees under the owning project', async () => {
  const a = await setup('a');
  const b = await setup('b');
  const linked = path.join(a.dataDir, 'opencode', 'worktree', 'project', 'fix');
  a.worktrees.add(linked);
  a.session('linked', 'Pinned in a linked checkout', { at: 2, list: null }, null, path.join(linked, 'subdir'));
  a.session('other', 'Pinned outside the project', { at: 3, list: null }, null, path.join(a.dataDir, 'another-project'));
  await a.sync();
  await b.sync();
  expect((await b.machineSessions())[a.deviceId]?.sessions).toEqual({
    linked: { title: 'Pinned in a linked checkout', pin: { at: 2, list: null } },
  });
});

it('syncs folder deletions while only the local session report is incomplete', async () => {
  const a = await setup('a');
  const b = await setup('b');
  a.session('pinned', 'Pinned', { at: 1, list: null });
  await a.create('folder', 'Folder', 'other');
  await a.sync();
  await b.sync();
  a.index.state = 'building';
  await a.remove('folder');
  await a.sync();
  await b.sync();
  expect(await b.folders()).toEqual([]);
  expect((await b.machineSessions())[a.deviceId]?.sessions).toHaveProperty('pinned');
});

it('coalesces index signals for filed and pinned sessions and ignores unrelated changes', async () => {
  const a = await setup('a');
  a.session('filed', 'Filed');
  a.session('pinned', 'Pinned', { at: 2, list: null });
  await a.create('folder', 'Folder', 'filed');
  await a.adapter.list();
  const dirty = vi.fn();
  const stop = a.adapter.watch(dirty);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    a.session('plain', 'Created');
    a.session('plain', 'Renamed');
    await vi.advanceTimersByTimeAsync(250);
    expect(dirty).not.toHaveBeenCalled();

    a.session('filed', 'First rename');
    await vi.advanceTimersByTimeAsync(150);
    a.session('filed', 'Second rename');
    a.session('pinned', 'Unpinned');
    await vi.advanceTimersByTimeAsync(100);
    expect(dirty).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(dirty).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(250);
    expect(dirty).toHaveBeenCalledTimes(1);
  } finally {
    stop();
    vi.useRealTimers();
  }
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

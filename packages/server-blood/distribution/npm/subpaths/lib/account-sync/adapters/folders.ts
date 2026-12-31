import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { binding } from '../../../native.js';
import { folderBody, importFolder, mergeFolder, normalizeFolders, wasDeleted } from '../../../folder-sync.js';
import { createProjectIdFromPath } from '../../projects/project-id.js';
import { machineSessionsSchema } from '../../session-folders/folder-changes.js';
import { MACHINE_SESSIONS_COMPONENT as sessions, machineSessionsItem, ownFolderMembers, ownMachineSessions } from './folder-sessions.js';
import { itemRevision, libraryDefaults } from './library-store.js';
import { createProjectScopeBindings, projectScopeOf } from './projects.js';
import { fileStamp, JSON_CONTENT_TYPE, parseJsonItem, watchFolder } from './support.js';
import type { MachineSessions, MachineSessionsMap, StoredFolderSnapshot as Snapshot } from '../../../../contracts/lib/session-folders/contracts.js';
import type { ApplyOp, ApplyResult, ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createFoldersAdapter as Create } from '../../../../contracts/lib/account-sync/adapters/folders.js';

const guard = binding<(op: ApplyOp, parts: string[], tag: string, pattern: RegExp, found: boolean,
  revision: () => string | null, deleted: () => boolean) => ApplyResult | null>('account.filingGuard');
const revision = (item: ItemBody | null) => item && itemRevision(item);
const rank = (op: ApplyOp) => Number(logicalKeyComponents(op.key)[1] === 'order');
const canonical = (original: ItemBody, next: ItemBody | null) => next && original.contentType === JSON_CONTENT_TYPE
  && !Object.keys(original.meta).length && Buffer.from(next.body).equals(original.body);
const fingerprint = (own: Map<string, MachineSessions>) => Array.from(own,
  ([dir, report]) => `${dir}\0${itemRevision(machineSessionsItem(report))}`).sort().join('\0');
function cached(reports: MachineSessionsMap, dir: string, id: string) {
  const rows = Object.hasOwn(reports, dir) && reports[dir];
  const value = rows && Object.hasOwn(rows, id) && rows[id];
  return value ? machineSessionsItem(value) : null;
}
function replace(reports: MachineSessionsMap, dir: string, id: string, value: MachineSessions | null) {
  const { [dir]: previous = {}, ...other } = reports;
  const { [id]: _previous, ...remaining } = previous;
  const devices = value ? { ...remaining, [id]: value } : remaining;
  return Object.keys(devices).length ? { ...other, [dir]: devices } : other;
}
export const createFoldersAdapter: typeof Create = ({
  sessionFoldersStore: store, projectIdentityRuntime: identities, dataDir, deviceId, sessionIndex, machineIdentity, projectWorktrees,
}, keyspace) => {
  const cache = store.openMachineSessionsCache(keyspace);
  const { list: projects, hasCheckout, boundDirectory } = createProjectScopeBindings(identities, dataDir, 'folders');
  const dirs = (map: Awaited<ReturnType<typeof projects>>) => Array.from(map.values(), entry => entry.directory);
  const filename = 'sessions-directories.json';
  let filed = new Set<string>();
  let waiting = false;
  let last = '';
  async function own(snapshot: Snapshot, directories: string[]) {
    if (sessionIndex.state() !== 'ready') return null;
    const machine = await machineIdentity();
    const result = await ownMachineSessions(snapshot, directories, sessionIndex.entries(), deviceId, machine, async dir => {
      const identity = identities.identityOf(createProjectIdFromPath(dir));
      const roots = await projectWorktrees(dir);
      return identity?.kind === 'git' && identity.subpath ? roots.map(root => path.join(root, identity.subpath)) : roots;
    }).catch(() => null);
    return sessionIndex.state() === 'ready' ? result : null;
  }
  async function local(snapshot: Snapshot, dir: string) {
    const value = (await own(snapshot, [dir]))?.get(dir);
    return value ? machineSessionsItem(value) : null;
  }
  return {
    ...libraryDefaults, namespace: 'folders', scopeOf: projectScopeOf,
    replicas: {
      matches(key) {
        const [, part, device] = logicalKeyComponents(key);
        return part === sessions && device !== undefined && device !== deviceId;
      },
      async read(key) {
        const [scope, , device] = logicalKeyComponents(key);
        const dir = scope && await boundDirectory(scope);
        const item = dir && device && cached(cache.read(), dir, device);
        return item ? { item, revision: itemRevision(item) } : null;
      },
    },
    async list() {
      const { mapped, snapshot } = await store.importSnapshot(async (current, at) => {
        const mapped = await projects();
        const snapshot = normalizeFolders(current, dirs(mapped), at, deviceId);
        return { snapshot, value: { mapped, snapshot } };
      });
      const directories = dirs(mapped);
      filed = new Set(directories.flatMap(dir => [...ownFolderMembers(snapshot.foldersMap[dir] ?? [], deviceId)]));
      const reports = await own(snapshot, directories);
      waiting = !reports;
      if (reports) last = fingerprint(reports);
      const items = [];
      const incompleteKeys = [];
      for (const [scope, { directory }] of mapped) {
        const key = logicalKey(scope, sessions, deviceId);
        const report = reports?.get(directory);
        if (report) items.push({ key, scope, fingerprint: itemRevision(machineSessionsItem(report)) });
        if (!reports) incompleteKeys.push(key);
        const parts = ['order'];
        for (const { id } of snapshot.foldersMap[directory] ?? []) {
          if (id && !id.includes('\0') && Buffer.byteLength(id) <= 1024) parts.push(id === 'order' || id.startsWith(':') ? `:${id}` : id);
        }
        for (const part of parts) {
          const item = folderBody(snapshot, directory, part, deviceId);
          if (item) items.push({ key: logicalKey(scope, part), scope, fingerprint: itemRevision(item) });
        }
      }
      return { scopes: Array.from(mapped.keys(), id => ({ id, complete: true })), items, incompleteKeys };
    },
    async read(key) {
      const [scope, part, device] = logicalKeyComponents(key);
      const dir = scope && (await projects()).get(scope)?.directory;
      if (dir && part) {
        const snapshot = await store.readCurrent();
        const item = device === undefined ? folderBody(snapshot, dir, part, deviceId)
          : part === sessions && device === deviceId ? await local(snapshot, dir) : null;
        if (item) return { item, revision: itemRevision(item) };
      }
      throw new Error('Folder item no longer exists');
    },
    apply: ops => store.importSnapshot(async (current, at) => {
      const mapped = await projects();
      const before = cache.read();
      let snapshot = current;
      let reports = before;
      async function machine(op: ApplyOp, directory: string, id: string): Promise<ApplyResult> {
        const { key } = op;
        const item = id === deviceId ? await local(current, directory) : cached(reports, directory, id);
        if (revision(item) !== op.expectedRevision) return { key, result: 'changed' };
        if (id === deviceId) return op.type === 'put' && item && Buffer.from(item.body).equals(op.item.body)
          ? { key, result: 'applied', revision: itemRevision(item) } : { key, result: 'deferred', reason: 'kept by this machine' };
        try {
          const row = op.type === 'put' ? parseJsonItem(op.item, machineSessionsSchema) : null;
          const next = row && machineSessionsItem(row);
          if (op.type === 'put' && !canonical(op.item, next)) throw new Error('Noncanonical machine sessions item');
          reports = replace(reports, directory, id, row);
          return { key, result: 'applied', revision: revision(next) };
        } catch { return { key, result: 'rejected', reason: 'invalid machine sessions item' }; }
      }
      async function change(op: ApplyOp): Promise<ApplyResult> {
        const { key } = op;
        const parts = logicalKeyComponents(key);
        const [scope, part = '', device] = parts;
        const project = scope && mapped.get(scope);
        const dir = project ? project.directory : '';
        const issue = guard(op, parts, sessions, /^[A-Za-z0-9_-]{1,128}$/, Boolean(project),
          () => revision(folderBody(current, dir, part, deviceId)), () => wasDeleted(current, snapshot, dir, part, at));
        if (issue) return issue;
        if (device !== undefined) return machine(op, dir, device);
        try {
          const next = importFolder(snapshot, dir, part, op, at);
          if (!next) return { key, result: 'deferred', reason: 'folder id already used in another scope' };
          const item = folderBody(next, dir, part, deviceId);
          if (op.type === 'put' && !canonical(op.item, item)) throw new Error('Noncanonical folder item');
          snapshot = next;
          return { key, result: 'applied', revision: revision(item) };
        } catch { return { key, result: 'rejected', reason: 'invalid folder item' }; }
      }
      const value: ApplyResult[] = [];
      for (const op of [...ops].sort((a, b) => rank(a) - rank(b))) value.push(await change(op));
      return { snapshot, value, afterCommit: reports !== before ? () => cache.replace(reports) : undefined };
    }),
    merge(input) {
      const { local, remote } = input;
      const [, part, device] = logicalKeyComponents(input.key);
      if (part === sessions && device !== undefined) return { type: device === deviceId && local.item ? 'take-local' : 'take-remote' };
      if (!local.item || !remote.item) return { type: 'take-remote' };
      const prefer = local.t > remote.t || (local.t === remote.t && local.device > remote.device);
      if (part === 'order') return { type: prefer ? 'take-local' : 'take-remote' };
      return { type: 'merged', item: mergeFolder(input, deviceId, prefer) };
    },
    watch(mark) {
      const release = store.retainScopes(scope => hasCheckout(scope).catch(() => true));
      const stop = store.subscribe(origin => origin ? mark({ origin }) : mark());
      const unsubscribe = identities.subscribe(() => mark());
      const unwatch = watchFolder(dataDir, mark, () => fileStamp(path.join(dataDir, filename)));
      let timer: NodeJS.Timeout | undefined;
      let version = 0;
      async function refresh(ticket: number) {
        const [mapped, snapshot] = await Promise.all([projects(), store.readCurrent()]);
        const reports = await own(snapshot, dirs(mapped));
        if (!reports || ticket !== version) return;
        const next = fingerprint(reports);
        if (next === last && !waiting) return;
        mark();
        waiting = false;
        last = next;
      }
      const off = sessionIndex.subscribe(change => {
        const id = change?.after?.id ?? change?.before?.id;
        if (id && !change?.before?.pin && !change?.after?.pin && !filed.has(id)) return;
        clearTimeout(timer);
        const ticket = ++version;
        timer = setTimeout(() => { void refresh(ticket).catch(() => undefined); }, 250).unref();
      });
      return () => { version++; clearTimeout(timer); release(); stop(); unsubscribe(); unwatch(); off(); cache.close(); };
    },
    async snapshot(dir) {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(dir, filename), JSON.stringify(await store.readCurrent()), { mode: 0o600 });
    },
  };
};

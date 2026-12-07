import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents, mergeFields } from '@openchamber/account-core';
import { z } from 'zod';
import type { MachineSessions, MachineSessionsMap, SessionFolder, StoredFolderSnapshot } from '../../session-folders/contracts.js';
import { folderAliases, folderSchema, joinSiblingFolders, machineSessionsSchema, resolveFolderAlias, siblingName, TOMBSTONE_TTL_MS } from '../../session-folders/folder-changes.js';
import { createProjectIdFromPath } from '../../projects/project-id.js';
import type { ApplyOp, ApplyResult, ItemBody, SyncAdapter } from '../contracts.js';
import { MACHINE_SESSIONS_COMPONENT, machineSessionsItem, ownFolderMembers, ownMachineSessions } from './folder-sessions.js';
import { createProjectScopeBindings, projectScopeOf } from './projects.js';
import type { AccountSyncServices } from './services.js';
import { fileStamp, JSON_CONTENT_TYPE, jsonItem, parseJsonItem, revisionOf, watchFolder } from './support.js';

const orderSchema = z.object({ ids: z.array(z.string()) });
const folderComponent = (id: string) => id === 'order' || id.startsWith(':') ? `:${id}` : id;
const folderIdOf = (component: string) => component.startsWith(':') ? component.slice(1) : component;
const sourcesOf = (folder: SessionFolder, deviceId: string) => {
  const sources = new Map(Object.entries(folder.sessionSources ?? {}));
  return Object.fromEntries(folder.sessionIds.map((id) => [id, sources.get(id) ?? deviceId]));
};
const folderItem = (folder: SessionFolder, deviceId: string): ItemBody => {
  const sessionIds = [...new Set(folder.sessionIds)].sort();
  return jsonItem({
    id: folder.id, name: folder.name, createdAt: folder.createdAt, parentId: folder.parentId ?? null, sessionIds,
    sessionSources: sourcesOf(folder, deviceId),
    mergedFolderIds: [...new Set(folder.mergedFolderIds ?? [])].filter((id) => id > folder.id).sort(),
  });
};

const orderOf = (snapshot: StoredFolderSnapshot, directory: string) =>
  snapshot.folderOrder?.[directory] ?? (snapshot.foldersMap[directory] ?? []).map(({ id }) => id);

const orderFolders = (folders: SessionFolder[], ids: string[]) => {
  const ranks = new Map(ids.map((id, rank) => [id, rank]));
  return folders.sort((a, b) => (ranks.get(a.id) ?? ids.length) - (ranks.get(b.id) ?? ids.length));
};

const normalizeSessionPlacement = (folders: SessionFolder[]) => {
  const placements = new Map<string, string>();
  for (const folder of folders) {
    for (const id of folder.sessionIds) {
      const previous = placements.get(id);
      if (previous === undefined || folder.id < previous) placements.set(id, folder.id);
    }
  }
  return folders.map((folder) => {
    const sessionIds = folder.sessionIds.filter((id) => placements.get(id) === folder.id);
    return sessionIds.length === folder.sessionIds.length ? folder : { ...folder, sessionIds };
  });
};

const normalizeSiblings = (current: StoredFolderSnapshot, directories: Iterable<string>, at: number, deviceId: string) => {
  let next = current;
  for (const directory of directories) {
    const before = current.foldersMap[directory] ?? [];
    const aliases = folderAliases(before);
    const retired = new Set<string>();
    const join = (winner: SessionFolder, loser: SessionFolder) => {
      const joined = joinSiblingFolders({ ...winner, sessionSources: sourcesOf(winner, deviceId) }, { ...loser, sessionSources: sourcesOf(loser, deviceId) });
      joined.sessionIds.sort();
      joined.mergedFolderIds = [...new Set([...(joined.mergedFolderIds ?? []), loser.id])].sort();
      aliases.set(loser.id, winner.id);
      retired.add(loser.id);
      return joined;
    };
    const reparent = (folder: SessionFolder) => {
      if (!folder.parentId) return folder;
      const parentId = resolveFolderAlias(folder.parentId, aliases);
      return parentId === folder.parentId ? folder : { ...folder, parentId: parentId === folder.id ? null : parentId };
    };
    const live = new Map(before.map((folder) => [folder.id, folder]));
    for (const folder of before) {
      const target = resolveFolderAlias(folder.id, aliases);
      const winner = target !== folder.id ? live.get(target) : undefined;
      if (!winner) continue;
      live.set(target, join(winner, folder));
      live.delete(folder.id);
    }
    let folders = [...live.values()].map(reparent);
    for (;;) {
      const byName = new Map<string, SessionFolder>();
      const unique: SessionFolder[] = [];
      for (const folder of folders) {
        const key = siblingName(folder);
        const other = byName.get(key);
        if (!other) {
          byName.set(key, folder);
          unique.push(folder);
          continue;
        }
        const [winner, loser] = folder.id < other.id ? [folder, other] : [other, folder];
        const joined = join(winner, loser);
        byName.set(key, joined);
        unique[unique.indexOf(other)] = joined;
      }
      if (unique.length === folders.length) break;
      folders = unique.map(reparent);
    }
    folders = normalizeSessionPlacement(folders);
    const oldOrder = orderOf(current, directory);
    const ids = [...new Set(oldOrder.map((id) => resolveFolderAlias(id, aliases)))];
    if (folders.length === before.length && folders.every((folder, i) => folder === before[i])
      && ids.length === oldOrder.length && ids.every((id, i) => id === oldOrder[i])) continue;
    next = {
      ...next,
      foldersMap: { ...next.foldersMap, [directory]: orderFolders(folders, ids) },
      folderOrder: { ...next.folderOrder, [directory]: ids },
      deletedFolderIds: { ...next.deletedFolderIds, ...Object.fromEntries([...retired].map((id) => [id, at])) },
      collapsedFolderIds: [...new Set(next.collapsedFolderIds.map((id) => resolveFolderAlias(id, aliases)))],
    };
  }
  return next;
};

const DEVICE_ID = /^[A-Za-z0-9_-]{1,128}$/;

const storedMachineSessions = (reports: MachineSessionsMap, directory: string, device: string) => {
  const byDevice = Object.hasOwn(reports, directory) ? reports[directory] : undefined;
  return byDevice && Object.hasOwn(byDevice, device) ? byDevice[device] ?? null : null;
};

const withMachineSessions = (reports: MachineSessionsMap, directory: string, device: string, value: MachineSessions | null): MachineSessionsMap => {
  const { [directory]: current = {}, ...scopes } = reports;
  const { [device]: _previous, ...devices } = current;
  const next = value ? { ...devices, [device]: value } : devices;
  return Object.keys(next).length > 0 ? { ...scopes, [directory]: next } : scopes;
};

type FoldersAdapterServices = Pick<AccountSyncServices, 'sessionFoldersStore' | 'projectIdentityRuntime' | 'dataDir' | 'deviceId' | 'sessionIndex' | 'machineIdentity' | 'projectWorktrees'>;
const INDEX_DEBOUNCE_MS = 250;

export const createFoldersAdapter = ({ sessionFoldersStore: store, projectIdentityRuntime, dataDir, deviceId, sessionIndex, machineIdentity, projectWorktrees }: FoldersAdapterServices, keyspace: string): SyncAdapter => {
  const { list: projects, hasCheckout, boundDirectory } = createProjectScopeBindings(projectIdentityRuntime, dataDir, 'folders');
  const file = path.join(dataDir, 'sessions-directories.json');
  const cache = store.openMachineSessionsCache(keyspace);
  let lastReport = '';
  let awaitingReport = false;
  let filed = new Set<string>();
  const ownSessions = async (snapshot: StoredFolderSnapshot, directories: string[]) => {
    if (sessionIndex.state() !== 'ready') return null;
    const machine = await machineIdentity();
    const own = await ownMachineSessions(snapshot, directories, sessionIndex.entries(), deviceId, machine, async (directory) => {
      const identity = projectIdentityRuntime.identityOf(createProjectIdFromPath(directory));
      const worktrees = await projectWorktrees(directory);
      return identity?.kind === 'git' && identity.subpath ? worktrees.map((worktree) => path.join(worktree, identity.subpath)) : worktrees;
    }).catch(() => null);
    return sessionIndex.state() === 'ready' ? own : null;
  };
  const readOwnMachineItem = async (snapshot: StoredFolderSnapshot, directory: string) => {
    const value = (await ownSessions(snapshot, [directory]))?.get(directory);
    return value ? machineSessionsItem(value) : null;
  };
  const reportFingerprint = (own: Map<string, MachineSessions>) => [...own]
    .map(([directory, value]) => [directory, revisionOf(machineSessionsItem(value).body)].join('\0')).sort().join('\0');
  const replicas = {
    matches(key: string) {
      const [, component, device] = logicalKeyComponents(key);
      return component === MACHINE_SESSIONS_COMPONENT && device !== undefined && device !== deviceId;
    },
    async read(key: string) {
      const [scope, , device] = logicalKeyComponents(key);
      const directory = scope ? await boundDirectory(scope) : null;
      const report = directory && device ? storedMachineSessions(cache.read(), directory, device) : null;
      const item = report ? machineSessionsItem(report) : null;
      return item ? { item, revision: revisionOf(item.body) } : null;
    },
  };
  const applyMachineSessions = async (reports: MachineSessionsMap, base: StoredFolderSnapshot, directory: string, device: string, op: ApplyOp): Promise<{ reports: MachineSessionsMap; value: ApplyResult }> => {
    const cached = device === deviceId ? null : storedMachineSessions(reports, directory, device);
    const item = device === deviceId ? await readOwnMachineItem(base, directory) : cached && machineSessionsItem(cached);
    if ((item ? revisionOf(item.body) : null) !== op.expectedRevision) return { reports, value: { key: op.key, result: 'changed' } };
    if (device === deviceId) {
      return op.type === 'put' && item && Buffer.from(item.body).equals(op.item.body)
        ? { reports, value: { key: op.key, result: 'applied', revision: revisionOf(item.body) } }
        : { reports, value: { key: op.key, result: 'deferred', reason: 'kept by this machine' } };
    }
    if (op.type === 'delete') return { reports: withMachineSessions(reports, directory, device, null), value: { key: op.key, result: 'applied', revision: null } };
    try {
      const parsed = parseJsonItem(op.item, machineSessionsSchema);
      const canonical = machineSessionsItem(parsed);
      if (op.item.contentType !== JSON_CONTENT_TYPE || Object.keys(op.item.meta).length !== 0 || !Buffer.from(canonical.body).equals(op.item.body)) {
        throw new Error('Noncanonical machine sessions item');
      }
      return { reports: withMachineSessions(reports, directory, device, parsed), value: { key: op.key, result: 'applied', revision: revisionOf(canonical.body) } };
    } catch {
      return { reports, value: { key: op.key, result: 'rejected', reason: 'invalid machine sessions item' } };
    }
  };
  const readItem = (snapshot: StoredFolderSnapshot, directory: string, component: string) => {
    if (component === 'order') {
      const ids = orderOf(snapshot, directory);
      return ids.length > 0 || snapshot.folderOrder?.[directory] ? jsonItem({ ids }) : null;
    }
    const id = folderIdOf(component);
    if (Object.hasOwn(snapshot.deletedFolderIds ?? {}, id)) return null;
    const folder = snapshot.foldersMap[directory]?.find((entry) => entry.id === id);
    return folder ? folderItem(folder, deviceId) : null;
  };

  const applyAt = (current: StoredFolderSnapshot, directory: string, component: string, op: ApplyOp, at: number) => {
    const folders = current.foldersMap[directory] ?? [];
    const order = orderOf(current, directory);
    if (component === 'order') {
      const folderOrder = { ...current.folderOrder };
      if (op.type === 'delete') delete folderOrder[directory];
      else folderOrder[directory] = parseJsonItem(op.item, orderSchema).ids;
      return {
        ...current, folderOrder,
        foldersMap: { ...current.foldersMap, [directory]: orderFolders([...folders], folderOrder[directory] ?? []) },
      };
    }
    const id = folderIdOf(component);
    const deletedFolderIds = { ...current.deletedFolderIds };
    const next = folders.filter((folder) => folder.id !== id);
    if (op.type === 'delete') Object.defineProperty(deletedFolderIds, id, { value: at, enumerable: true, configurable: true, writable: true });
    else {
      const folder = parseJsonItem(op.item, folderSchema);
      if (folder.id !== id) throw new Error('Folder id does not match its key');
      if (Object.entries(current.foldersMap).some(([scope, entries]) => scope !== directory && entries.some((entry) => entry.id === id))) {
        return null;
      }
      delete deletedFolderIds[id];
      next.push(folder);
    }
    return { ...current, deletedFolderIds, foldersMap: { ...current.foldersMap, [directory]: orderFolders(next, order) } };
  };

  return {
    namespace: 'folders',
    schemaVersion: 1,
    upload: { mode: 'debounce', ms: 5000 },
    keepBase: 'body',
    compress: true,
    pad: false,
    available: () => ({ ok: true }),
    replicas,
    scopeOf: projectScopeOf,
    async list() {
      const { mapped, snapshot } = await store.importSnapshot(async (current, at) => {
        const mapped = await projects();
        const normalized = normalizeSiblings(current, [...mapped.values()].map(({ directory }) => directory), at, deviceId);
        return { snapshot: normalized, value: { mapped, snapshot: normalized } };
      });
      const directories = [...mapped.values()].map(({ directory }) => directory);
      filed = new Set(directories.flatMap((directory) => [...ownFolderMembers(snapshot.foldersMap[directory] ?? [], deviceId)]));
      const own = await ownSessions(snapshot, directories);
      awaitingReport = own === null;
      if (own) lastReport = reportFingerprint(own);
      const items = [];
      const incompleteKeys = [];
      for (const [scope, { directory }] of mapped) {
        const key = logicalKey(scope, MACHINE_SESSIONS_COMPONENT, deviceId);
        const ownValue = own?.get(directory);
        if (ownValue) items.push({ key, scope, fingerprint: revisionOf(machineSessionsItem(ownValue).body) });
        if (own === null) incompleteKeys.push(key);
        const components = ['order', ...(snapshot.foldersMap[directory] ?? [])
          .filter(({ id }) => id && !id.includes('\u0000') && Buffer.byteLength(id) <= 1024)
          .map(({ id }) => folderComponent(id))];
        for (const component of components) {
          const item = readItem(snapshot, directory, component);
          if (item) items.push({ key: logicalKey(scope, component), scope, fingerprint: revisionOf(item.body) });
        }
      }
      return { scopes: [...mapped.keys()].map((id) => ({ id, complete: true })), items, incompleteKeys };
    },
    async read(key) {
      const [scope, component, device] = logicalKeyComponents(key);
      const project = scope ? (await projects()).get(scope) : undefined;
      const snapshot = project && component ? await store.readCurrent() : null;
      const item = !project || !component || !snapshot ? null
        : device === undefined ? readItem(snapshot, project.directory, component)
          : component === MACHINE_SESSIONS_COMPONENT && device === deviceId ? await readOwnMachineItem(snapshot, project.directory) : null;
      if (!item) throw new Error('Folder item no longer exists');
      return { item, revision: revisionOf(item.body) };
    },
    apply: (ops) => store.importSnapshot(async (current, at) => {
      const mapped = await projects();
      let snapshot = current;
      const before = cache.read();
      let reports = before;
      const value: ApplyResult[] = [];
      const byOrder = (op: ApplyOp) => Number(logicalKeyComponents(op.key)[1] === 'order');
      for (const op of [...ops].sort((a, b) => byOrder(a) - byOrder(b))) {
        const [scope, component, device, extra] = logicalKeyComponents(op.key);
        const project = scope ? mapped.get(scope) : undefined;
        const machineKey = component === MACHINE_SESSIONS_COMPONENT && device !== undefined && DEVICE_ID.test(device) && extra === undefined;
        if (!component || (device !== undefined && !machineKey) || scope !== op.scope) {
          value.push({ key: op.key, result: 'rejected', reason: 'invalid folder key' });
          continue;
        }
        if (!project) {
          value.push({ key: op.key, result: 'deferred', reason: 'project unavailable' });
          continue;
        }
        if (machineKey) {
          const result = await applyMachineSessions(reports, current, project.directory, device, op);
          reports = result.reports;
          value.push(result.value);
          continue;
        }
        const item = readItem(current, project.directory, component);
        if ((item ? revisionOf(item.body) : null) !== op.expectedRevision) {
          value.push({ key: op.key, result: 'changed' });
          continue;
        }
        const id = folderIdOf(component);
        const tombstones = current.deletedFolderIds ?? {};
        const deletedAt = Object.hasOwn(tombstones, id) ? tombstones[id] : undefined;
        if (op.type === 'put' && component !== 'order' && deletedAt !== undefined && at - deletedAt <= TOMBSTONE_TTL_MS) {
          const folders = snapshot.foldersMap[project.directory] ?? [];
          const winner = resolveFolderAlias(id, folderAliases(folders));
          if (winner === id || !folders.some((folder) => folder.id === winner)) {
            value.push({ key: op.key, result: 'deferred', reason: 'folder deleted locally' });
            continue;
          }
        }
        try {
          const imported = applyAt(snapshot, project.directory, component, op, at);
          if (!imported) {
            value.push({ key: op.key, result: 'deferred', reason: 'folder id already used in another scope' });
            continue;
          }
          const next = readItem(imported, project.directory, component);
          if (op.type === 'put' && (!next || op.item.contentType !== JSON_CONTENT_TYPE || Object.keys(op.item.meta).length !== 0
            || !Buffer.from(next.body).equals(op.item.body))) throw new Error('Noncanonical folder item');
          snapshot = imported;
          value.push({ key: op.key, result: 'applied', revision: next ? revisionOf(next.body) : null });
        } catch {
          value.push({ key: op.key, result: 'rejected', reason: 'invalid folder item' });
        }
      }
      return { snapshot, value, afterCommit: reports === before ? undefined : () => cache.replace(reports) };
    }),
    merge({ key, base, local, remote }) {
      const [, component, device] = logicalKeyComponents(key);
      if (component === MACHINE_SESSIONS_COMPONENT && device !== undefined) {
        return device === deviceId && local.item ? { type: 'take-local' } : { type: 'take-remote' };
      }
      if (!local.item || !remote.item) return { type: 'take-remote' };
      if (logicalKeyComponents(key)[1] === 'order') {
        return local.t > remote.t || (local.t === remote.t && local.device > remote.device)
          ? { type: 'take-local' } : { type: 'take-remote' };
      }
      const left = parseJsonItem(local.item, folderSchema);
      const right = parseJsonItem(remote.item, folderSchema);
      const preferLocal = local.t > remote.t || (local.t === remote.t && local.device > remote.device);
      if (!base && siblingName(left) === siblingName(right)) {
        const joined = preferLocal ? joinSiblingFolders(left, right) : joinSiblingFolders(right, left);
        return { type: 'merged', item: folderItem(joined, deviceId) };
      }
      const ancestor = base && parseJsonItem(base, folderSchema);
      const fields = ({ id, name, createdAt, parentId, sessionIds, mergedFolderIds }: SessionFolder) =>
        ({ id, name, createdAt, parentId: parentId ?? null, sessionIds, mergedFolderIds: mergedFolderIds ?? [] });
      const { merged } = mergeFields({
        base: ancestor && fields(ancestor), local: { ...local, value: fields(left) },
        remote: { ...remote, value: fields(right) }, sets: ['sessionIds', 'mergedFolderIds'],
      });
      const { merged: sources } = mergeFields({
        base: ancestor?.sessionSources ?? null, local: { ...local, value: left.sessionSources ?? {} },
        remote: { ...remote, value: right.sessionSources ?? {} },
      });
      const folder = folderSchema.parse({ ...merged, sessionSources: sources });
      return { type: 'merged', item: folderItem(folder, deviceId) };
    },
    watch(markDirty) {
      const releaseScopes = store.retainScopes((scope) => hasCheckout(scope).catch(() => true));
      const stopStore = store.subscribe((origin) => origin ? markDirty({ origin }) : markDirty());
      const stopProjects = projectIdentityRuntime.subscribe(() => markDirty());
      const stopFile = watchFolder(dataDir, markDirty, () => fileStamp(file));
      let timer: ReturnType<typeof setTimeout> | undefined;
      let version = 0;
      const stopSessions = sessionIndex.subscribe((change) => {
        const id = change?.after?.id ?? change?.before?.id;
        if (id && !change?.before?.pin && !change?.after?.pin && !filed.has(id)) return;
        clearTimeout(timer);
        const scheduled = ++version;
        timer = setTimeout(() => {
          void Promise.all([projects(), store.readCurrent()])
            .then(([mapped, snapshot]) => ownSessions(snapshot, [...mapped.values()].map(({ directory }) => directory)))
            .then((own) => {
              if (!own || version !== scheduled) return;
              const fingerprint = reportFingerprint(own);
              if (fingerprint === lastReport && !awaitingReport) return;
              markDirty();
              awaitingReport = false;
              lastReport = fingerprint;
            }).catch(() => {});
        }, INDEX_DEBOUNCE_MS);
        timer.unref();
      });
      return () => { version += 1; clearTimeout(timer); releaseScopes(); stopStore(); stopProjects(); stopFile(); stopSessions(); cache.close(); };
    },
    async snapshot(dir) {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(dir, 'sessions-directories.json'), JSON.stringify(await store.readCurrent()), { mode: 0o600 });
    },
  };
};

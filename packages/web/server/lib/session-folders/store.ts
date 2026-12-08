import { isRecord } from '../shared/guards.js';
import { TOMBSTONE_TTL_MS, applyFolderChanges, folderAliases, joinSiblingFolders, resolveFolderAlias } from './folder-changes.js';
import type {
  FolderChange,
  FolderSnapshot,
  FolderTombstones,
  MachineSessionsMap,
  MemberTombstones,
  SessionFolder,
  SessionFoldersDependencies,
  SessionFoldersMap,
  StoredFolderSnapshot,
} from './contracts.js';

export const MAX_SESSION_FOLDERS_BODY_BYTES = 4 * 1024 * 1024;

export class SessionFoldersError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'SessionFoldersError';
    this.status = status;
  }
}

export const isObjectRecord = (value: unknown): value is object => isRecord(value);

const isSessionId = (value: unknown): value is string => typeof value === 'string';
const isDeletionTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const isPositiveRevision = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const hasFiniteRevision = (value: unknown): value is number => Number.isFinite(value);

const isSessionFolder = (folder: unknown): folder is SessionFolder => (
  isObjectRecord(folder)
  && 'id' in folder && typeof folder.id === 'string'
  && 'name' in folder && typeof folder.name === 'string'
  && 'sessionIds' in folder && Array.isArray(folder.sessionIds)
  && folder.sessionIds.every(isSessionId)
  && 'createdAt' in folder && typeof folder.createdAt === 'number'
  && Number.isFinite(folder.createdAt)
  && (!('parentId' in folder) || folder.parentId === undefined || folder.parentId === null || typeof folder.parentId === 'string')
  && (!('sessionSources' in folder) || folder.sessionSources === undefined
    || (isObjectRecord(folder.sessionSources) && Object.values(folder.sessionSources).every(isSessionId)))
  && (!('mergedFolderIds' in folder) || folder.mergedFolderIds === undefined
    || (Array.isArray(folder.mergedFolderIds) && folder.mergedFolderIds.every(isSessionId)))
);

const isSessionFolderList = (value: unknown): value is SessionFolder[] => (
  Array.isArray(value) && value.every(isSessionFolder)
);

const isSessionFoldersMap = (foldersMap: unknown): foldersMap is SessionFoldersMap => (
  isObjectRecord(foldersMap)
  && Object.values(foldersMap).every(isSessionFolderList)
);

const isFolderTombstones = (tombstones: unknown): tombstones is FolderTombstones | undefined => (
  tombstones === undefined
  || (isObjectRecord(tombstones)
    && Object.values(tombstones).every(isDeletionTime))
);

const isMemberTombstones = (tombstones: unknown): tombstones is MemberTombstones | undefined => (
  tombstones === undefined
  || (isObjectRecord(tombstones)
    && Object.values(tombstones).every((members) => members !== undefined && isFolderTombstones(members)))
);

export const isStoredFolderSnapshot = (snapshot: unknown): snapshot is StoredFolderSnapshot => (
  isObjectRecord(snapshot)
  && 'version' in snapshot && snapshot.version === 1
  && 'foldersMap' in snapshot && isSessionFoldersMap(snapshot.foldersMap)
  && 'collapsedFolderIds' in snapshot && Array.isArray(snapshot.collapsedFolderIds)
  && snapshot.collapsedFolderIds.every(isSessionId)
  && (!('deletedFolderIds' in snapshot) || isFolderTombstones(snapshot.deletedFolderIds))
  && (!('folderOrder' in snapshot) || snapshot.folderOrder === undefined || (isObjectRecord(snapshot.folderOrder)
    && Object.values(snapshot.folderOrder).every((order) => Array.isArray(order) && order.every(isSessionId))))
  && (!('removedMemberIds' in snapshot) || isMemberTombstones(snapshot.removedMemberIds))
);

const EMPTY_SNAPSHOT: FolderSnapshot = Object.freeze({ version: 1, foldersMap: {}, collapsedFolderIds: [], updatedAt: 0 });

const mergeTombstones = (current: FolderTombstones | undefined, incoming: FolderTombstones | undefined, now: number) => {
  const merged: FolderTombstones = {};
  for (const source of [current, incoming]) {
    if (source === undefined) continue;
    for (const [folderId, deletedAt] of Object.entries(source)) {
      if (now - deletedAt > TOMBSTONE_TTL_MS) continue;
      merged[folderId] = Math.max(merged[folderId] ?? 0, deletedAt);
    }
  }
  return merged;
};

const mergeSnapshots = (current: StoredFolderSnapshot, incoming: StoredFolderSnapshot, now: number): FolderSnapshot => {
  const deletedFolderIds = mergeTombstones(current.deletedFolderIds, incoming.deletedFolderIds, now);
  const currentMap = current.foldersMap;
  const incomingMap = incoming.foldersMap;
  const mergedScopes: SessionFoldersMap = {};
  for (const scope of new Set([...Object.keys(currentMap), ...Object.keys(incomingMap)])) {
    const currentFolders = currentMap[scope];
    const incomingFolders = incomingMap[scope];
    if (!Array.isArray(incomingFolders) || incomingFolders.length === 0) {
      if (Array.isArray(currentFolders) && currentFolders.length > 0) {
        mergedScopes[scope] = currentFolders;
      }
      continue;
    }
    if (!Array.isArray(currentFolders) || currentFolders.length === 0) {
      mergedScopes[scope] = incomingFolders;
      continue;
    }
    const foldersById = new Map(currentFolders.map((folder) => [folder.id, folder]));
    const idByName = new Map(currentFolders.map((folder) => [folder.name.toLowerCase(), folder.id]));
    for (const folder of incomingFolders) {
      const twinId = idByName.get(folder.name.toLowerCase());
      const twin = twinId !== undefined && twinId !== folder.id ? foldersById.get(twinId) : undefined;
      if (twinId !== undefined && twin !== undefined) {
        foldersById.delete(twinId);
        foldersById.set(folder.id, joinSiblingFolders(twin, folder, folder));
        continue;
      }
      foldersById.set(folder.id, folder);
    }
    mergedScopes[scope] = [...foldersById.values()];
  }
  for (const [scope, folders] of Object.entries(mergedScopes)) {
    const kept = folders.filter((folder) => deletedFolderIds[folder.id] === undefined);
    if (kept.length > 0) {
      mergedScopes[scope] = kept;
    } else {
      delete mergedScopes[scope];
    }
  }
  const incomingFolderIds = new Set(
    Object.values(incomingMap).flatMap((folders) => folders.map((folder) => folder.id)),
  );
  const incomingCollapsed = incoming.collapsedFolderIds;
  const currentCollapsed = current.collapsedFolderIds;
  const collapsedFolderIds = [
    ...new Set([
      ...incomingCollapsed,
      ...currentCollapsed.filter((folderId) => !incomingFolderIds.has(folderId)),
    ]),
  ].filter((folderId) => deletedFolderIds[folderId] === undefined);
  const updatedAt = Math.max(
    hasFiniteRevision(current.updatedAt) ? current.updatedAt : 0,
    hasFiniteRevision(incoming.updatedAt) ? incoming.updatedAt : 0,
  );
  return { ...current, foldersMap: mergedScopes, collapsedFolderIds, deletedFolderIds, updatedAt };
};

const isMissingFileError = (error: unknown): error is { code: 'ENOENT' } => (
  error !== null
  && (typeof error === 'object' || typeof error === 'function')
  && 'code' in error
  && error.code === 'ENOENT'
);

const redirectState = (snapshot: StoredFolderSnapshot) => Object.entries(snapshot.foldersMap)
  .flatMap(([scope, folders]) => [...folderAliases(folders)].map(([from, to]) => JSON.stringify([scope, from, to])))
  .sort().join('\0');

export const createSessionFoldersStore = (dependencies: SessionFoldersDependencies) => {
  const {
    fsPromises,
    path,
    openchamberDataDir,
    onChanged = () => {},
    onRedirectsChanged,
    now = Date.now,
  } = dependencies;

  const filePath = path.join(openchamberDataDir, 'sessions-directories.json');
  let saveQueue = Promise.resolve();
  let cache: { account: string; reports: MachineSessionsMap } | null = null;
  let cacheRevision = 0;
  let fileRevision = 0;

  const publishCache = () => {
    cacheRevision = Math.max(now(), fileRevision + 1, cacheRevision + 1);
    onChanged(cacheRevision);
  };
  const view = (snapshot: StoredFolderSnapshot): StoredFolderSnapshot => cacheRevision === 0 && snapshot.machineSessions === undefined ? snapshot : ({
    ...snapshot, updatedAt: cacheRevision === 0 ? snapshot.updatedAt : Math.max(cacheRevision, hasFiniteRevision(snapshot.updatedAt) ? snapshot.updatedAt : 0),
    machineSessions: cache?.reports,
  });

  const ensureDir = async () => {
    await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
  };

  const readCurrentNullable = async () => {
    const currentRaw = await fsPromises.readFile(filePath, 'utf8').catch((error) => {
      if (isMissingFileError(error)) return null;
      throw error;
    });
    if (currentRaw === null) return EMPTY_SNAPSHOT;
    try {
      const parsed: unknown = JSON.parse(currentRaw);
      if (!isStoredFolderSnapshot(parsed)) return null;
      const { machineSessions: _legacyReports, ...snapshot } = parsed;
      fileRevision = Math.max(fileRevision, hasFiniteRevision(snapshot.updatedAt) ? snapshot.updatedAt : 0);
      return snapshot;
    } catch {
      return null;
    }
  };

  const writeSnapshot = async (snapshot: StoredFolderSnapshot) => {
    let tmp: string | undefined;
    try {
      await ensureDir();
      tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      await fsPromises.writeFile(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
      await fsPromises.rename(tmp, filePath);
      fileRevision = Math.max(fileRevision, hasFiniteRevision(snapshot.updatedAt) ? snapshot.updatedAt : 0);
    } catch (error) {
      if (tmp) await fsPromises.unlink(tmp).catch(() => {});
      throw error;
    }
  };

  const serialize = <T,>(task: () => Promise<T>) => {
    const pending = saveQueue.then(task, task);
    saveQueue = pending.then(() => undefined, () => undefined);
    return pending;
  };

  const listeners = new Set<(origin?: 'user') => void>();
  const retainedScopeChecks = new Set<(scope: string) => Promise<boolean>>();
  const notify = (origin?: 'user') => {
    for (const listener of listeners) listener(origin);
  };
  const announce = (before: StoredFolderSnapshot, next: FolderSnapshot, origin?: 'user') => {
    notify(origin);
    try {
      if (cacheRevision >= next.updatedAt) cacheRevision += 1;
      onChanged(Math.max(next.updatedAt, cacheRevision));
      if (onRedirectsChanged && redirectState(before) !== redirectState(next)) onRedirectsChanged(next.updatedAt);
    } catch {
      return;
    }
  };

  const readSnapshot = async (): Promise<(StoredFolderSnapshot & { exists: true }) | { version: 1; exists: false }> => {
    let raw: string | null;
    let revision: number;
    do {
      revision = cacheRevision;
      raw = await fsPromises.readFile(filePath, 'utf8').catch((error) => {
        if (isMissingFileError(error)) return null;
        throw error;
      });
    } while (revision !== cacheRevision);
    if (raw === null) return cacheRevision === 0 ? { version: 1, exists: false } : { ...view(EMPTY_SNAPSHOT), exists: true };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new SessionFoldersError('Stored session folders are malformed', 500);
    }
    if (!isStoredFolderSnapshot(parsed) || !isPositiveRevision(parsed.updatedAt)) {
      throw new SessionFoldersError('Stored session folders have an invalid shape', 500);
    }
    fileRevision = Math.max(fileRevision, parsed.updatedAt);
    return { ...view(parsed), exists: true };
  };

  const readCurrent = async (): Promise<StoredFolderSnapshot> => {
    const current = await readCurrentNullable();
    if (!current) throw new SessionFoldersError('Stored session folders are malformed', 500);
    return current;
  };

  const respectRetainedScopes = async (changes: FolderChange[]): Promise<FolderChange[]> => {
    if (retainedScopeChecks.size === 0) return changes;
    return Promise.all(changes.map(async (change) => {
      if (change.type !== 'forget-scopes') return change;
      const scopeKeys = [];
      for (const scope of change.scopeKeys) {
        const keep = await Promise.all([...retainedScopeChecks].map((check) => check(scope)));
        if (!keep.includes(true)) scopeKeys.push(scope);
      }
      return { ...change, scopeKeys };
    }));
  };

  const applyChanges = (changes: FolderChange[]) => serialize(async () => {
    const current = await readCurrentNullable();
    if (!current) throw new SessionFoldersError('Stored session folders are malformed', 500);
    const { snapshot, changed } = applyFolderChanges(current, await respectRetainedScopes(changes), now());
    if (changed) {
      if (Buffer.byteLength(JSON.stringify(snapshot), 'utf8') > MAX_SESSION_FOLDERS_BODY_BYTES) {
        throw new SessionFoldersError('Session folders too large', 413);
      }
      await writeSnapshot(snapshot);
      announce(current, snapshot, 'user');
    }
    return { snapshot: view(snapshot), changed, exists: changed || current !== EMPTY_SNAPSHOT || cacheRevision > 0 };
  });

  const mutate = <T,>(
    plan: (current: StoredFolderSnapshot, timestamp: number) => { changes: FolderChange[]; value: T },
  ) => serialize(async () => {
    const current = await readCurrentNullable();
    if (!current) throw new SessionFoldersError('Stored session folders are malformed', 500);
    const timestamp = now();
    const { changes, value } = plan(current, timestamp);
    if (changes.length === 0) {
      return { snapshot: current, changed: false, value };
    }
    const { snapshot, changed } = applyFolderChanges(current, await respectRetainedScopes(changes), timestamp);
    if (changed) {
      if (Buffer.byteLength(JSON.stringify(snapshot), 'utf8') > MAX_SESSION_FOLDERS_BODY_BYTES) {
        throw new SessionFoldersError('Session folders too large', 413);
      }
      await writeSnapshot(snapshot);
      announce(current, snapshot);
    }
    return { snapshot, changed, value };
  });

  const mergeWholeCopy = (body: StoredFolderSnapshot) => serialize(async () => {
    const current = await readCurrentNullable() ?? EMPTY_SNAPSHOT;
    const merged = mergeSnapshots(current, body, now());
    const changed = JSON.stringify(merged.foldersMap) !== JSON.stringify(current.foldersMap ?? {});
    const outgoing = changed
      ? { ...merged, updatedAt: Math.max(merged.updatedAt, now(), (hasFiniteRevision(current.updatedAt) ? current.updatedAt : 0) + 1) }
      : merged;
    await writeSnapshot(outgoing);
    if (changed) announce(current, outgoing, 'user');
    else if (JSON.stringify(current.deletedFolderIds) !== JSON.stringify(outgoing.deletedFolderIds)) notify('user');
    return { snapshot: outgoing, changed };
  });

  const importSnapshot = <T,>(plan: (current: StoredFolderSnapshot, timestamp: number) => {
    snapshot: StoredFolderSnapshot;
    value: T;
    afterCommit?: (() => void) | undefined;
  } | Promise<{ snapshot: StoredFolderSnapshot; value: T; afterCommit?: (() => void) | undefined }>) => serialize(async () => {
    const current = await readCurrent();
    const timestamp = now();
    const { snapshot, value, afterCommit } = await plan(current, timestamp);
    if (snapshot === current) {
      afterCommit?.();
      return value;
    }
    const updatedAt = Math.max(timestamp, (hasFiniteRevision(current.updatedAt) ? current.updatedAt : 0) + 1);
    if (Buffer.byteLength(JSON.stringify(snapshot), 'utf8') > MAX_SESSION_FOLDERS_BODY_BYTES) {
      throw new SessionFoldersError('Session folders too large', 413);
    }
    const next = { ...snapshot, updatedAt };
    await writeSnapshot(next);
    afterCommit?.();
    announce(current, next);
    return value;
  });

  const readTargetResolver = async () => {
    const snapshot = await readCurrent();
    const aliasesByScope = new Map(Object.entries(snapshot.foldersMap).map(([scope, folders]) => [scope, folderAliases(folders)]));
    return (directory: string, projectDirectory: string, target: string) => {
      const currentScope = aliasesByScope.get(directory);
      const fromDirectory = currentScope ? resolveFolderAlias(target, currentScope) : target;
      const projectScope = aliasesByScope.get(projectDirectory);
      return projectScope ? resolveFolderAlias(fromDirectory, projectScope) : fromDirectory;
    };
  };

  return {
    now,
    readSnapshot,
    readCurrent,
    applyChanges,
    mutate,
    mergeWholeCopy,
    importSnapshot,
    readTargetResolver,
    openMachineSessionsCache(account: string) {
      const previous = cache;
      const owner: NonNullable<typeof cache> = { account, reports: {} };
      cache = owner;
      if (previous && Object.keys(previous.reports).length > 0) publishCache();
      return {
        read: () => cache === owner ? cache.reports : {},
        replace(reports: MachineSessionsMap) {
          if (cache !== owner || cache.reports === reports) return;
          cache.reports = reports;
          publishCache();
        },
        close() {
          if (cache !== owner) return;
          cache = null;
          if (Object.keys(owner.reports).length > 0) publishCache();
        },
      };
    },
    retainScopes(check: (scope: string) => Promise<boolean>) {
      retainedScopeChecks.add(check);
      return () => { retainedScopeChecks.delete(check); };
    },
    subscribe(listener: (origin?: 'user') => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
};

export type SessionFoldersStore = ReturnType<typeof createSessionFoldersStore>;

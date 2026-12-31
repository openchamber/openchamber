import { z } from 'zod';
import { binding } from '../../native.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { isRecord } from '../shared/guards.js';
import { applyFolderChanges, folderAliases, folderSchema, resolveFolderAlias } from './folder-changes.js';
import type { FolderChange, StoredFolderSnapshot as Snapshot, FolderSnapshot, MachineSessionsMap } from './contracts.js';
import type { createSessionFoldersStore as Create } from '../../../contracts/lib/session-folders/store.js';

export const MAX_SESSION_FOLDERS_BODY_BYTES = 4194304;
export class SessionFoldersError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = 'SessionFoldersError';
  }
}
const tombstones = z.record(z.string(), z.number().finite());
const schema = z.object({
  version: z.literal(1), foldersMap: z.record(z.string(), folderSchema.array()),
  collapsedFolderIds: z.string().array(), deletedFolderIds: tombstones.optional(),
  removedMemberIds: z.record(z.string(), tombstones).optional(),
  folderOrder: z.record(z.string(), z.string().array()).optional(),
});
export const isObjectRecord = (value: unknown): value is object => isRecord(value);
export const isPositiveRevision = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
export const isStoredFolderSnapshot = (value: unknown): value is Snapshot => schema.safeParse(value).success;
const empty: FolderSnapshot = Object.freeze({ version: 1, foldersMap: {}, collapsedFolderIds: [], updatedAt: 0 });
const merge = binding<(current: Snapshot, incoming: Snapshot, at: number, clock: () => number) =>
  { snapshot: FolderSnapshot; changed: boolean }>('core.folderMerge');
type Owner = { account: string; reports: MachineSessionsMap };
type CacheState = {
  cache: Owner | null; now: () => number; changed: (at: number) => void; cacheRevision: number; fileRevision: number;
};
const view = binding<(state: CacheState, snapshot: Snapshot) => Snapshot>('core.folderView');
const cache = binding<{
  (state: CacheState, action: 'open' | 'replace' | 'close', owner: Owner, reports?: MachineSessionsMap): void;
  (state: CacheState, action: 'read', owner: Owner): MachineSessionsMap;
}>('core.folderCache');
const revision = (row: Snapshot) => typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? row.updatedAt : 0;
function redirects(row: Snapshot) {
  const keys: string[] = [];
  for (const [scope, entries] of Object.entries(row.foldersMap)) {
    for (const [from, to] of folderAliases(entries)) keys.push(JSON.stringify([scope, from, to]));
  }
  return keys.sort().join('\0');
}
function checkSize(row: Snapshot) {
  if (Buffer.byteLength(JSON.stringify(row)) > MAX_SESSION_FOLDERS_BODY_BYTES) throw new SessionFoldersError('Session folders too large', 413);
}
export const createSessionFoldersStore: typeof Create = ({
  fsPromises: fs, path, openchamberDataDir, onChanged = () => undefined, onRedirectsChanged, now = Date.now,
}) => {
  const file = path.join(openchamberDataDir, 'sessions-directories.json');
  const state = { now, changed: onChanged, cacheRevision: 0, fileRevision: 0, cache: null };
  const listeners = new Set<(origin?: 'user') => void>();
  const checks = new Set<(scope: string) => Promise<boolean>>();
  let queue = Promise.resolve();
  function serialize<T>(task: () => Promise<T>) {
    const operation = queue.then(task);
    queue = operation.then(() => undefined, () => undefined);
    return operation;
  }
  async function raw() {
    try { return await fs.readFile(file, 'utf8'); }
    catch (error) {
      if (isMissingFileError(error)) return null;
      throw error;
    }
  }
  const malformed = () => new SessionFoldersError('Stored session folders are malformed', 500);
  async function readCurrent() {
    const text = await raw();
    if (text === null) return empty;
    let row: unknown;
    try { row = JSON.parse(text); } catch { throw malformed(); }
    if (!isStoredFolderSnapshot(row)) throw malformed();
    const { machineSessions: _legacy, ...stored } = row;
    state.fileRevision = Math.max(state.fileRevision, revision(stored));
    return stored;
  }
  async function write(row: Snapshot) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      await fs.writeFile(temp, JSON.stringify(row, null, 2), 'utf8');
      await fs.rename(temp, file);
      state.fileRevision = Math.max(state.fileRevision, revision(row));
    } catch (error) {
      await fs.unlink(temp).catch(() => undefined);
      throw error;
    }
  }
  function notify(origin?: 'user') { for (const listener of listeners) listener(origin); }
  function announce(before: Snapshot, after: FolderSnapshot, origin?: 'user') {
    notify(origin);
    try {
      if (state.cacheRevision >= after.updatedAt) ++state.cacheRevision;
      onChanged(Math.max(after.updatedAt, state.cacheRevision));
      if (onRedirectsChanged && redirects(before) !== redirects(after)) onRedirectsChanged(after.updatedAt);
    } catch { return; }
  }
  async function retained(change: FolderChange): Promise<FolderChange> {
    if (change.type !== 'forget-scopes' || !checks.size) return change;
    const scopeKeys = [];
    for (const key of change.scopeKeys) {
      const votes = await Promise.all([...checks].map(check => check(key)));
      if (!votes.includes(true)) scopeKeys.push(key);
    }
    return { ...change, scopeKeys };
  }
  async function commit(current: Snapshot, changes: FolderChange[], at?: number) {
    const result = applyFolderChanges(current, await Promise.all(changes.map(retained)), at ?? now());
    if (result.changed) {
      checkSize(result.snapshot);
      await write(result.snapshot);
      announce(current, result.snapshot, at === undefined ? 'user' : undefined);
    }
    return result;
  }
  return {
    now, readCurrent,
    async readSnapshot() {
      let text: string | null;
      let previous: number;
      do { previous = state.cacheRevision; text = await raw(); } while (state.cacheRevision !== previous);
      if (text === null) return previous ? { ...view(state, empty), exists: true } : { version: 1, exists: false };
      let row: unknown;
      try { row = JSON.parse(text); } catch { throw malformed(); }
      if (!isStoredFolderSnapshot(row) || !isPositiveRevision(row.updatedAt)) {
        throw new SessionFoldersError('Stored session folders have an invalid shape', 500);
      }
      state.fileRevision = Math.max(state.fileRevision, row.updatedAt);
      return { ...view(state, row), exists: true };
    },
    applyChanges: changes => serialize(async () => {
      const current = await readCurrent();
      const { changed, snapshot } = await commit(current, changes);
      return { snapshot: view(state, snapshot), changed, exists: changed || current !== empty || state.cacheRevision > 0 };
    }),
    mutate: plan => serialize(async () => {
      const current = await readCurrent();
      const at = now();
      const { changes, value } = plan(current, at);
      if (!changes.length) return { snapshot: current, changed: false, value };
      return { ...await commit(current, changes, at), value };
    }),
    mergeWholeCopy: incoming => serialize(async () => {
      const current = await readCurrent().catch(error => {
        if (error instanceof SessionFoldersError) return empty;
        throw error;
      });
      const result = merge(current, incoming, now(), now);
      await write(result.snapshot);
      if (result.changed) announce(current, result.snapshot, 'user');
      else if (JSON.stringify(current.deletedFolderIds) !== JSON.stringify(result.snapshot.deletedFolderIds)) notify('user');
      return result;
    }),
    importSnapshot: plan => serialize(async () => {
      const current = await readCurrent();
      const time = now();
      const { snapshot, value, afterCommit } = await plan(current, time);
      if (snapshot === current) { afterCommit?.(); return value; }
      checkSize(snapshot);
      const next = { ...snapshot, updatedAt: Math.max(time, revision(current) + 1) };
      await write(next);
      afterCommit?.();
      announce(current, next);
      return value;
    }),
    async readTargetResolver() {
      const { foldersMap } = await readCurrent();
      const scopes = new Map(Object.entries(foldersMap).map(([key, rows]) => [key, folderAliases(rows)]));
      return (directory, project, target) => {
        for (const scope of [directory, project]) {
          const aliases = scopes.get(scope);
          if (aliases) target = resolveFolderAlias(target, aliases);
        }
        return target;
      };
    },
    openMachineSessionsCache(account) {
      const owner = { account, reports: {} };
      cache(state, 'open', owner);
      return {
        read: () => cache(state, 'read', owner),
        replace: reports => cache(state, 'replace', owner, reports),
        close: () => cache(state, 'close', owner),
      };
    },
    retainScopes(check) { checks.add(check); return () => { checks.delete(check); }; },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
};
export type SessionFoldersStore = ReturnType<typeof Create>;

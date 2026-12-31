import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { projectConfigFileStemOf } from '../projects/project-id.js';
import { resolveWriteTarget, withJsonTargets, writeJsonAtomic } from '../shared/atomic-json.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { isMemoryRecord, isMemoryText } from './contracts.js';
import { findThreatPattern } from './threat-patterns.js';
import type { MemoryEntry, MemoryScope, MemoryTarget, MemoryWriteInput, MemoryRecord } from './contracts.js';
import type { AgentMemoryRuntime as Runtime, createAgentMemoryRuntime as Create } from '../../../contracts/lib/agent-memory/runtime.js';
export type * from '../../../contracts/lib/agent-memory/runtime.js';

export const MEMORY_TITLE_MAX_LENGTH = 60;
export const MEMORY_BODY_MAX_LENGTH = 2000;
type Location = ReturnType<Runtime['resolveTarget']>;
type Bound = NonNullable<Awaited<ReturnType<Runtime['getDreamBinding']>>>;
type Pass = NonNullable<Awaited<ReturnType<Runtime['endDreamPass']>>>;
type Store = NonNullable<ReturnType<Pass['stores']['get']>>;
type Passes = Map<string, Pass | null>;
type Context = Parameters<Runtime['remove']>[2];
type Result = Awaited<ReturnType<Runtime['create']>>;
type State = Awaited<ReturnType<Runtime['recordDream']>>;
type Check = () => Promise<void>;
const newest = (a: MemoryEntry, b: MemoryEntry) => b.updatedAt - a.updatedAt;
const clean = binding<(rows: unknown[], now: number, scope: MemoryScope, detect: typeof findThreatPattern,
  order: typeof newest) => MemoryEntry[]>('core.memoryClean');
const input = binding<(fields: MemoryWriteInput, edit: boolean) => MemoryWriteInput>('core.memoryInput');
const insert = binding<(rows: MemoryEntry[], fields: MemoryWriteInput, now: number, scope: MemoryScope,
  id: () => string, detect: typeof findThreatPattern, split: RegExp) => Result>('core.memoryCreate');
const edit = binding<(row: MemoryEntry, fields: MemoryWriteInput, now: number, increment: boolean,
  detect: typeof findThreatPattern) => MemoryEntry>('core.memoryEdit');
const merge = binding<(source: MemoryEntry[], into: MemoryEntry[], order: typeof newest) => MemoryEntry[]>('core.memoryMerge');
const undo = binding<(current: MemoryEntry[], before: MemoryEntry[], after: { id: string; updatedAt: number }[],
  scope: MemoryScope, order: typeof newest) => MemoryEntry[]>('core.memoryUndo');
const bound = binding<(current: Bound | null, expected: Bound) => boolean>('core.memoryBound');
const document = binding<(value: MemoryRecord) => boolean>('core.memoryDocument');
const passes = binding<{
  (op: 'begin', map: Passes, id: string, targets: { target: MemoryTarget; key: string; binding: Bound }[]): void;
  (op: 'end', map: Passes, id: string): Pass | null;
  (op: 'create', map: Passes, id?: string): void;
  (op: 'open', map: Passes, id: string | undefined, key: string): { pass: Pass; store: Store } | null;
  (op: 'verify', map: Passes, id: string | undefined, data: { pass: Pass; matched: boolean }): void;
  (op: 'commit', map: Passes, id: string | undefined, data: { store: Store; before: MemoryEntry; after: MemoryEntry | null }): void;
}>('core.memoryPass');
const count = z.number().int().nonnegative().catch(0);
const record = z.object({
  finishedAt: z.number().nonnegative(), status: z.enum(['done', 'failed']).catch('done'),
  merged: count, removed: count, rewritten: count, undone: z.boolean().catch(false),
  error: z.string().min(1).transform(text => text.slice(0, 500)).nullable().catch(null),
  toDocs: z.array(z.string().min(1)).max(200).catch([]),
}).nullable().catch(null);
const history = z.object({
  memoryFile: z.string().optional(), lastRunAt: z.number().nonnegative().nullable().catch(null),
  record, snapshot: z.array(z.unknown()).nullable().catch(null),
  after: z.array(z.object({ id: z.string().min(1), updatedAt: z.number() })).nullable().catch(null),
});
const conflict = (message = 'Memory target changed or is outside the dreaming pass') => Object.assign(new Error(message), { status: 409 });
const wrongFile = 'Dream state belongs to a different or unverified memory file';
const projectId = (id?: string) => {
  const key = isMemoryText(id) && id.trim();
  if (!key) throw new Error('projectId is required');
  if (!/^[a-zA-Z0-9._:-]+$/.test(key)) throw new Error('projectId contains unsupported characters');
  return key;
};
const randomId = () => globalThis.crypto?.randomUUID?.() ?? `mem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
const serialize = (data: { entries: MemoryEntry[] } | (State & { memoryFile: string })) => JSON.stringify({ version: 1, ...data }, null, 2);
const sanitize = (rows: unknown[], now: number, scope: MemoryScope) => clean(rows, now, scope, findThreatPattern, newest);

export const createAgentMemoryRuntime: typeof Create = deps => {
  const { fsPromises: fs, path, createId = randomId, storageIdOf = id => id } = deps;
  const project = (key: string): Location => ({
    scope: 'project', key: `project:${key}`, filePath: path.join(deps.projectsDirPath, projectConfigFileStemOf(key), 'memory.json'),
  });
  const resolveTarget: Runtime['resolveTarget'] = target => {
    if (target?.scope === 'project') return project(projectId(storageIdOf(projectId(target.projectId))));
    if (target?.scope !== 'global') throw new Error('scope is required');
    return { scope: 'global', key: 'global', filePath: path.join(deps.userConfigRoot, 'memory.json') };
  };
  const lock = createKeyedSerializer();
  const listeners = new Set<Parameters<Runtime['subscribe']>[0]>();
  const sessions: Passes = new Map();
  const locked = <T>(where: Location, action: () => Promise<T>) =>
    lock(where.key, () => withJsonTargets(fs, [where.filePath], action));
  async function json(file: string) {
    let raw: string;
    try { raw = await fs.readFile(file, 'utf8'); }
    catch (error) {
      if (isMemoryRecord(error) && error.code === 'ENOENT') return undefined;
      throw error;
    }
    try {
      const data: unknown = JSON.parse(raw);
      return isMemoryRecord(data) ? data : null;
    } catch { return null; }
  }
  async function entries(where: Location, mode: 'read' | 'strict' | 'write' = 'read'): Promise<MemoryEntry[]> {
    const data = await json(where.filePath);
    if (data === undefined) return [];
    if (!Array.isArray(data?.entries)) throw new Error('Stored agent memory is malformed');
    const now = mode === 'strict' ? 0 : Date.now();
    if (mode === 'write' && where.scope === 'global' && data.entries.length > 60 && sanitize(data.entries, now, 'project').length > 60) {
      throw new Error('The memory file exceeds the global limit; saving would remove entries');
    }
    const rows = sanitize(data.entries, now, where.scope);
    if (mode === 'strict' && rows.length !== data.entries.length) throw new Error('Stored agent memory has incomplete entries');
    return rows;
  }
  const read: Runtime['read'] = async target => ({ version: 1, entries: await entries(resolveTarget(target)) });
  async function write(where: Location, rows: MemoryEntry[], context?: Context, verify?: Check, committed?: () => void) {
    await writeJsonAtomic(fs, where.filePath, serialize({ entries: rows }), verify ? 'pinned' : 'follow', undefined, verify);
    committed?.();
    for (const listener of listeners) listener(context?.origin ? { origin: context.origin } : undefined);
  }
  const statePath = (where: Location) => path.join(path.dirname(where.filePath), 'memory-dream.json');
  async function locate(where: Location): Promise<Bound | null> {
    const memoryFile = await resolveWriteTarget(fs, where.filePath);
    let stateFile = statePath(where);
    const file = await json(stateFile);
    if (file !== undefined) {
      if (!file || document(file)) return null;
      const parsed = history.safeParse(file).data;
      if (!parsed) return null;
      if (parsed.memoryFile !== memoryFile) {
        if ((await fs.lstat(stateFile)).isSymbolicLink()) return null;
        if (parsed.memoryFile) {
          const suffix = createHash('sha256').update(memoryFile).digest('hex');
          stateFile = path.join(path.dirname(stateFile), `memory-dream-${suffix}.json`);
          const other = await json(stateFile);
          if (other !== undefined && (other?.memoryFile !== memoryFile || document(other) || !(await fs.lstat(stateFile)).isFile())) return null;
        }
      }
    }
    const stateTarget = await resolveWriteTarget(fs, stateFile);
    return stateTarget === memoryFile ? null : { memoryFile, stateFile, stateTarget };
  }
  const getDreamBinding: Runtime['getDreamBinding'] = async target => locate(resolveTarget(target)).catch(() => null);
  const matchesDreamBinding: Runtime['matchesDreamBinding'] = async (target, expected) => bound(await getDreamBinding(target), expected);
  const readDreamState: Runtime['readDreamState'] = async target => {
    const where = resolveTarget(target);
    const empty = { lastRunAt: null, record: null, snapshot: null, after: null };
    try {
      const files = await locate(where);
      if (!files) return empty;
      const parsed = history.safeParse(await json(files.stateFile)).data;
      if (!parsed) return empty;
      const { memoryFile, lastRunAt, record, snapshot, after } = parsed;
      if (!memoryFile) return (await fs.lstat(files.stateFile)).isSymbolicLink() ? empty : { ...empty, lastRunAt, record };
      if (memoryFile !== files.memoryFile) return empty;
      return { lastRunAt, record, snapshot: snapshot && sanitize(snapshot, Date.now(), where.scope), after };
    } catch { return empty; }
  };
  async function saveState(where: Location, files: Bound, state: State, detached = false) {
    const { memoryFile, stateTarget, stateFile } = files;
    const old = await json(stateTarget);
    if (old && document(old)) throw new Error('Dream state points to a memory or project context file');
    if ((old?.memoryFile !== undefined || (detached && old !== undefined)) && old?.memoryFile !== memoryFile) throw conflict(wrongFile);
    const verify = async () => {
      if (await resolveWriteTarget(fs, stateFile) !== stateTarget || (!detached && !bound(await locate(where), files))) throw conflict();
    };
    await verify();
    await writeJsonAtomic(fs, stateTarget, serialize({ memoryFile, ...state }), 'pinned', undefined, verify);
  }
  const mutate = async (target: MemoryTarget, memoryId: string | undefined, patch: MemoryWriteInput | null, context?: Context) => {
    const id = isMemoryText(memoryId) && memoryId.trim();
    if (!id) throw new Error('memoryId is required');
    const fields = patch === null ? null : input(patch, true);
    const targetFile = resolveTarget(target);
    const session = context?.sessionId;
    const pending = passes('open', sessions, session, targetFile.key);
    const where = pending ? { ...targetFile, filePath: pending.store.binding.memoryFile } : targetFile;
    const verify = pending ? async () => {
      const { pass, store } = pending;
      passes('verify', sessions, session, { pass, matched: await matchesDreamBinding(store.target, store.binding) });
    } : undefined;
    return locked(where, async () => {
      await verify?.();
      const rows = await entries(where, 'write');
      const index = rows.findIndex(row => row.id === id);
      const before = rows[index];
      if (!before) return { entries: rows, entry: null, deleted: false };
      const after = fields && edit(before, fields, Date.now(), Boolean(session && sessions.get(session)), findThreatPattern);
      if (after) rows[index] = after;
      else rows.splice(index, 1);
      await write(where, rows, context, verify, () => {
        if (pending) passes('commit', sessions, session, { store: pending.store, before, after });
      });
      return { entries: rows, entry: after, deleted: !after };
    });
  };
  return {
    resolveTarget, read, getDreamBinding, matchesDreamBinding, readDreamState,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async readSyncEntries(target) { return { version: 1, entries: await entries(resolveTarget(target), 'strict') }; },
    async readAll(projectId) {
      const [global, project] = await Promise.allSettled([
        read({ scope: 'global' }), projectId ? read({ scope: 'project', projectId }) : { entries: [] },
      ]);
      return {
        global: global.status === 'fulfilled' ? global.value.entries : [], project: project.status === 'fulfilled' ? project.value.entries : [],
        globalFailed: global.status === 'rejected', projectFailed: project.status === 'rejected',
      };
    },
    importEntry(target, id, value, matches, available) {
      const where = resolveTarget(target);
      return locked(where, async () => {
        if (!available()) return 'unavailable';
        const rows = await entries(where, 'strict');
        const old = rows.find(item => item.id === id);
        if (!matches(old ?? null)) return 'changed';
        const next = rows.filter(item => item.id !== id);
        if (value) {
          const [item] = sanitize([value], Date.now(), where.scope);
          if (item?.id !== id || next.length >= (where.scope === 'global' ? 60 : 200)) return 'invalid';
          next.push(item);
        }
        if (old || value) await write(where, next);
        return 'applied';
      });
    },
    async create(target, value) {
      const where = resolveTarget(target);
      const fields = input(value, false);
      return locked(where, async () => {
        const now = Date.now();
        const result = insert(await entries(where, 'write'), fields, now, where.scope, createId, findThreatPattern, /[^\p{L}\p{N}]+/u);
        await write(where, result.entries);
        return result;
      });
    },
    async update(target, id, patch, context) {
      const { entry, entries } = await mutate(target, id, patch ?? {}, context);
      return entry && { entry, entries };
    },
    async remove(target, id, context) {
      const { deleted, entries } = await mutate(target, id, null, context);
      return { deleted, entries };
    },
    beginDreamPass(id, targets) {
      passes('begin', sessions, id, targets.map(item => ({ ...item, key: resolveTarget(item.target).key })));
    },
    async endDreamPass(id) {
      const pass = passes('end', sessions, id);
      if (pass) await Promise.all([...pass.stores.keys()].map(key => lock(key, () => Promise.resolve())));
      return pass;
    },
    assertDreamMayCreate(id) { passes('create', sessions, id); },
    async recordDream(target, data, expected, detached) {
      const where = resolveTarget(target);
      const files = expected ?? await locate(where);
      if (!files) throw conflict(wrongFile);
      return lock(where.key, () => withJsonTargets(fs, [files.stateTarget], async () => {
        const snapshot = Array.isArray(data.snapshot) ? data.snapshot : null;
        const state = {
          lastRunAt: data.lastRunAt, record: record.parse(data.record ?? null), snapshot,
          after: snapshot && Array.isArray(data.after) ? data.after : null,
        };
        await saveState(where, files, state, detached);
        return state;
      }));
    },
    async undoDream(target, hint) {
      const where = resolveTarget(target);
      const files = await getDreamBinding(target);
      if (!files) return null;
      return lock(where.key, () => withJsonTargets(fs, [files.memoryFile, files.stateTarget], async () => {
        if (!bound(await locate(where), files)) return null;
        const state = await readDreamState(target);
        if (!state.record || state.record.undone || !state.snapshot || !state.after) return null;
        const restored = undo(await entries(where, 'write'), state.snapshot, state.after, where.scope, newest);
        if (!bound(await locate(where), files)) return null;
        await write({ ...where, filePath: files.memoryFile }, restored, hint, async () => {
          if (!await matchesDreamBinding(target, files)) throw conflict();
        });
        const record = { ...state.record, undone: true };
        await saveState(where, files, { lastRunAt: state.lastRunAt, record, snapshot: null, after: null });
        return { entries: restored, record };
      }));
    },
    async adoptProjectMemory(sourceKey, targetKey) {
      const source = project(projectId(sourceKey));
      const target = project(projectId(targetKey));
      if (source.key === target.key) return;
      const from = statePath(source);
      const to = statePath(target);
      const paths = [source.filePath, target.filePath, from, to];
      await lock(target.key, () => lock(source.key, () => withJsonTargets(fs, paths, async () => {
        const previous = await json(source.filePath);
        if (previous !== undefined) {
          if (!Array.isArray(previous?.entries)) throw new Error(`Stored agent memory ${source.filePath} is malformed`);
          const current = await json(target.filePath);
          if (current !== undefined && !Array.isArray(current?.entries)) throw new Error(`Stored agent memory ${target.filePath} is malformed`);
          const now = Date.now();
          const rows = Array.isArray(current?.entries) ? current.entries : [];
          await write(target, merge(sanitize(previous.entries, now, 'project'), sanitize(rows, now, 'project'), newest));
        }
        if (await json(to) !== undefined) return;
        const parsed = history.safeParse(await json(from)).data;
        if (!parsed) return;
        const { memoryFile, ...state } = parsed;
        const link = await fs.lstat(from);
        if (memoryFile ? memoryFile !== await resolveWriteTarget(fs, source.filePath) : link.isSymbolicLink()) return;
        const stat = link.isSymbolicLink() ? await fs.stat(from) : link;
        const data = memoryFile ? state : { ...state, snapshot: null, after: null };
        await writeJsonAtomic(fs, to, serialize({ ...data, memoryFile: await resolveWriteTarget(fs, target.filePath) }), 'follow', stat.mode & 0o7777);
        if (link.isFile()) await fs.rm(from);
      })));
    },
  };
};

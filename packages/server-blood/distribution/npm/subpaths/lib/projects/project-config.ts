import { z } from 'zod';
import { binding } from '../../native.js';
import { whileReachable } from '../directory-reachability/while-reachable.js';
import type { JsonObject, JsonValue } from '../magic-prompts/runtime.js';
import { isLoopCheckApproved, type DiscoveredLoop, type LoopDefinition } from '../scheduled-tasks/loops.js';
import { readProcessInstance } from '../scheduled-tasks/process-instance.js';
import { asNonEmptyString, hasProperties, isRecord, isString } from '../shared/guards.js';
import type { ScheduledTask, ScheduledTaskInput, ScheduledWorktreeCleanup, SharedProjectDocument, SharedProjectRead } from './contracts.js';
import { createDeletedTaskRecords } from './deleted-task-records.js';
import { createProjectFileLocks } from './file-lock.js';
import { adoptLoopDefinition, holdUnapprovedLoops, loopAdoptionGuard } from './loop-task-adoption.js';
import { createPersonalSetupStorage } from './personal-setup-storage.js';
import { resolvePlansDirectory } from './plans-directory.js';
import { projectConfigFileStemOf, projectPathFromId } from './project-id.js';
import * as setup from './project-setup.js';
import { normalizeExecution } from './scheduled-task-execution.js';
import { normalizeSchedule } from './scheduled-task-schedule.js';
import { hasStateFields, keepServerOwnedState, normalizeState } from './scheduled-task-state.js';
import { createScheduledTaskSync } from './scheduled-task-sync.js';
import { assertTaskTextWithinLimits } from './task-text-limits.js';
import type * as API from '../../../contracts/lib/projects/project-config.js';
export type { ProjectConfigDependencies } from '../../../contracts/lib/projects/project-config.js';

type Runtime = ReturnType<typeof API.createProjectConfigRuntime>;
type Snapshot = { scheduledTasks: ScheduledTask[]; rawTasksByID: Map<string, JsonValue> };
const normalizers = {
  state: normalizeState, schedule: normalizeSchedule, execution: normalizeExecution,
  target: /^[A-Za-z0-9_-]{4,128}$/, invalidBranch: /\s|[^ -\uFFFF]/,
};
const taskOf = binding<(input: ScheduledTaskInput | JsonValue, existing: ScheduledTask | null,
  api: typeof normalizers & { createId: () => string }, now: number, refresh: boolean) => ScheduledTask>('spaces.configTask');
const storedRows = binding<(tasks: ScheduledTask[], raw: Snapshot['rawTasksByID'], replaced: Set<string>,
  updated: string | null, consumed: boolean, clone: (item: JsonObject) => JsonObject) => (ScheduledTask | JsonValue)[]>('spaces.configRows');
const validId = /^[a-zA-Z0-9._:-]+$/;
const cleanup = z.object({
  projectID: z.string().regex(validId), projectDirectory: z.string().min(1), worktreeDirectory: z.string().min(1),
  directoryIdentity: z.string().min(1), sessionID: z.string().min(1), branch: z.string().nullable(),
  startedAt: z.number().finite(), ownerPID: z.number().int().nonnegative(), ownerInstance: z.string().min(1).optional(),
  phase: z.enum(['waiting', 'removing']),
});
function sanitizeProjectID(id?: string) {
  const key = asNonEmptyString(id);
  if (!key) throw new Error('projectId is required');
  if (!validId.test(key)) throw new Error('projectId contains unsupported characters');
  return key;
}
function taskKey(id: string) {
  const key = asNonEmptyString(id);
  if (!key) throw new Error('taskId is required');
  return key;
}
const approvals = (doc: JsonObject): JsonObject => isRecord(doc.loopApprovals) ? doc.loopApprovals : {};
const message = <T>(cause: T) => hasProperties(cause) ? cause.message ?? cause : cause;
const checkout = (id: string | undefined, doc: SharedProjectDocument) =>
  projectPathFromId(id ?? '') || asNonEmptyString(doc.projectPath) || '';
const missing = { status: 'missing' } as const;

export const createProjectConfigRuntime: typeof API.createProjectConfigRuntime = ({
  fsPromises: fs, path, projectsDirPath: root, storageIdOf = id => id, switchNotesTodosStorage,
  createTaskID: createId = () => crypto.randomUUID(),
}) => {
  const { withFileWriteLock } = createProjectFileLocks({ fsPromises: fs, path });
  const api = { ...normalizers, createId };
  const resolveProjectConfigPath = (id?: string) => path.join(root, `${projectConfigFileStemOf(sanitizeProjectID(id))}.json`);
  const lock = async <T>(id: string | undefined, work: () => Promise<T>) =>
    withFileWriteLock(sanitizeProjectID(id), resolveProjectConfigPath(id), work);
  function legacy(id?: string) {
    const key = sanitizeProjectID(id);
    return projectConfigFileStemOf(key) === key ? null : path.join(root, `${key}.json`);
  }
  async function read(file: string, codes: string[], strict = false): Promise<JsonObject | null> {
    let text;
    try { text = await fs.readFile(file, 'utf8'); }
    catch (error) {
      if (hasProperties(error) && isString(error.code) && codes.includes(error.code)) return null;
      throw error;
    }
    const value: JsonValue = JSON.parse(text);
    if (isRecord(value)) return value;
    if (strict) throw new Error('Stored project configuration is malformed');
    return {};
  }
  async function load(id?: string, strict = false): Promise<JsonObject> {
    const doc = await read(resolveProjectConfigPath(id), ['ENOENT'], strict);
    if (doc) return doc;
    const old = legacy(id);
    return old ? await read(old, ['ENOENT', 'ENAMETOOLONG'], strict) ?? {} : {};
  }
  async function atomic(file: string, value: SharedProjectDocument | string) {
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    try {
      await fs.writeFile(tmp, isString(value) ? value : JSON.stringify(value, null, 2), 'utf8');
      await fs.rename(tmp, file);
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw error;
    }
  }
  async function save(id: string | undefined, doc: SharedProjectDocument) {
    await atomic(resolveProjectConfigPath(id), doc);
    const old = legacy(id);
    if (old) await fs.rm(old, { force: true }).catch(() => undefined);
  }
  const personal = createPersonalSetupStorage({
    path, projectsDirPath: root, sanitizeProjectID, storageIdOf, withFileWriteLock, withProjectWriteLock: lock,
    readJsonDocumentIfPresent: read, writeJsonDocumentAtomic: atomic, readCheckoutDocument: load, writeCheckoutDocument: save,
  });
  async function snapshot(id: string, strict = false): Promise<Snapshot> {
    const { scheduledTasks: raw } = await load(id, strict);
    if (strict && raw !== undefined && !Array.isArray(raw)) throw new Error('Stored scheduled tasks are malformed');
    const now = Date.now();
    const scheduledTasks: ScheduledTask[] = [];
    const rawTasksByID = new Map<string, JsonValue>();
    for (const row of Array.isArray(raw) ? raw : []) {
      try {
        if (strict && (!isRecord(row) || !asNonEmptyString(row.id))) throw new Error('Stored scheduled task has no id');
        const task = taskOf(row, null, api, now, false);
        scheduledTasks.push(task);
        rawTasksByID.set(task.id, row);
      } catch (error) { if (strict) throw error; }
    }
    return { scheduledTasks, rawTasksByID };
  }
  async function write(id: string, current: Snapshot, tasks: ScheduledTask[], replaced = new Set<string>(),
    updated: string | null = null, consumed = false) {
    const scheduledTasks = storedRows(tasks, current.rawTasksByID, replaced, updated, consumed, row => ({ ...row }));
    await save(id, { ...await load(id), version: 1, scheduledTasks });
  }
  const sync = createScheduledTaskSync<Snapshot>({
    withLock: lock, read: id => snapshot(id, true), createId, write,
    normalize: (input, prior) => taskOf(assertTaskTextWithinLimits(input), prior, api, Date.now(), false),
  });
  const deletedTasks = createDeletedTaskRecords(path.join(root, '.account-sync', 'deleted-tasks.json'), {
    read, write: atomic, lock: withFileWriteLock, storageIdOf, lockProject: lock, mayBeSynced: sync.mayBeSynced,
    readTasks: async id => Array.isArray((await load(id, true)).scheduledTasks) ? (await snapshot(id, true)).scheduledTasks : null,
  });
  const upsertScheduledTask: Runtime['upsertScheduledTask'] = (id, input, options) => lock(id, async () => {
    const now = Date.now();
    const current = await snapshot(id);
    const key = asNonEmptyString(input?.id);
    const tasks = current.scheduledTasks.slice();
    const index = tasks.findIndex(item => item.id === key);
    const prior = tasks[index] ?? null;
    const task = taskOf(assertTaskTextWithinLimits({ ...input, loopFile: prior?.loopFile }), prior, api, now, true);
    await options?.guard?.(prior);
    task.state = keepServerOwnedState(task.state, prior?.state, options?.consumedOnce);
    sync.assignOwnership(task, prior, options);
    tasks[index < 0 ? tasks.length : index] = task;
    const commit = () => write(id, current, tasks, new Set([task.id]));
    if (task.loopFile) await commit();
    else {
      await deletedTasks.saveTask(id, task.id, commit);
      if (!options?.localRunState) sync.notifyTasks(options?.origin ? { origin: options.origin } : undefined);
    }
    return { task, tasks, created: !prior };
  });
  const deleteScheduledTask: Runtime['deleteScheduledTask'] = (id, taskID, options) => lock(id, async () => {
    const key = taskKey(taskID);
    const current = await snapshot(id);
    const removed = current.scheduledTasks.filter(item => item.id === key);
    await options?.guard?.(removed[0] ?? null);
    const tasks = current.scheduledTasks.filter(item => item.id !== key);
    if (removed.length) {
      await deletedTasks.recordTasks(id, removed, () => write(id, current, tasks));
      if (removed.some(task => !task.loopFile)) sync.notifyTasks(options?.origin ? { origin: options.origin } : undefined);
    }
    return { deleted: removed.length > 0, tasks };
  });
  const updateScheduledTaskStateIf: Runtime['updateScheduledTaskStateIf'] = (id, taskID, predicate, patch, options) =>
    lock(id, async () => {
      const key = taskKey(taskID);
      const current = await snapshot(id);
      const tasks = current.scheduledTasks.slice();
      const index = tasks.findIndex(item => item.id === key);
      const prior = tasks[index];
      if (!prior || !predicate(prior)) return { task: prior ?? null, tasks, updated: false };
      const consumed = prior.enabled && prior.schedule.kind === 'once' && options?.consumeOnce?.(prior) === true;
      const fields = options?.resolvePatch?.(prior) ?? (hasStateFields(patch) ? patch : {});
      const state = { ...prior.state, ...fields, updatedAt: Date.now() };
      if (consumed) state.nextRunAt = undefined;
      const task = { ...prior, state: normalizeState(state, prior.state) };
      if (consumed) {
        task.enabled = false;
        sync.assignOwnership(task, prior, { localRunState: true });
      }
      tasks[index] = task;
      await write(id, current, tasks, new Set(), task.id, consumed);
      return { task, tasks, updated: true };
    });
  type Loop = DiscoveredLoop & { definition: LoopDefinition };
  const group = (loop: Loop) => loop.accountImportId ?? `name:${loop.definition.name}`;
  const reconcileLoopTasks: Runtime['reconcileLoopTasks'] = (id, loops) => lock(id, async () => {
    const now = Date.now();
    const current = await snapshot(id);
    const held = new Map<string, NonNullable<ScheduledTask['loopApproval']>>();
    const active = new Map<string, boolean>();
    const byPath = new Map<string, Loop>();
    const pending = new Map<string, Loop>();
    for (const loop of holdUnapprovedLoops(loops, approvals(await load(id)), held)) {
      if (!loop?.filePath || !isString(loop.filePath)) continue;
      active.set(loop.filePath, Boolean(loop.held || active.get(loop.filePath)));
      if (loop.definition && isRecord(loop.definition)) {
        const resolved = { ...loop, definition: loop.definition };
        byPath.set(loop.filePath, resolved);
        pending.set(group(resolved), resolved);
      }
    }
    const owns = sync.methods.ownsScheduledTask;
    const canAdopt = loopAdoptionGuard(current.scheduledTasks, owns);
    const tasks: ScheduledTask[] = [];
    const changed = new Set<string>();
    const consumed = new Set<string>();
    for (const task of current.scheduledTasks) {
      const file = task.loopFile;
      const foreign = sync.isForeignLoopBinding(task);
      if (file && (!active.has(file) || (foreign && byPath.has(file)))) continue;
      const candidate = file ? byPath.get(file) : !task.takenOver && pending.get(`name:${task.name}`);
      if (candidate && canAdopt(task, candidate)) {
        try {
          const next = taskOf(adoptLoopDefinition(task, candidate, owns(task)), task, api, now, false);
          tasks.push(next);
          changed.add(next.id);
          pending.delete(group(candidate));
          consumed.add(candidate.filePath);
          byPath.delete(candidate.filePath);
        } catch (error) {
          console.warn(`[scheduled-tasks] skipped loop ${candidate.filePath} for task "${task.name}":`, message(error));
          tasks.push(task);
        }
      } else if (!file || !consumed.has(file)) {
        const disable = task.enabled && file && (foreign || active.get(file));
        if (disable) changed.add(task.id);
        tasks.push(disable ? { ...task, enabled: false } : task);
      }
    }
    const taken = new Set(tasks.map(task => task.id));
    for (const { accountImportId, scope, definition, filePath } of pending.values()) {
      const key = accountImportId ?? `loop:${scope}:${definition.name}`;
      try {
        const task = taskOf({ id: taken.has(key) ? undefined : key, ...definition, loopFile: filePath }, null, api, now, false);
        tasks.push(task);
        taken.add(task.id);
        changed.add(task.id);
      } catch (error) { console.warn(`[scheduled-tasks] skipped loop ${filePath}:`, message(error)); }
    }
    const retained = new Set(tasks.filter(task => !task.loopFile).map(task => task.id));
    await deletedTasks.recordTasks(id, current.scheduledTasks.filter(task => !retained.has(task.id)), () => write(id, current, tasks, changed));
    return tasks.map(task => {
      const loopApproval = task.loopFile && held.get(task.loopFile);
      return loopApproval ? { ...task, loopApproval } : task;
    });
  });
  const sharedFile = (dir: string) => path.join(dir, ...setup.SHARED_CONFIG_RELATIVE_PATH.split('/'));
  const notesFile = (dir: string) => dir ? path.join(dir, ...setup.NOTES_TODOS_RELATIVE_PATH.split('/')) : null;
  async function readSharedProjectFile(dir: string): Promise<SharedProjectRead<JsonObject>> {
    let text;
    try { text = await whileReachable(dir, () => fs.readFile(sharedFile(dir), 'utf8')); }
    catch (error) {
      if (hasProperties(error) && error.code === 'ENOENT') return missing;
      return { status: 'invalid', unread: true, reason: error instanceof Error ? error.message : String(error) };
    }
    return setup.parseSharedProjectConfig(text);
  }
  async function checkedShared(dir: string) {
    const found = dir && await whileReachable(dir, () => fs.stat(dir)).catch(() => null);
    if (!found || !found.isDirectory()) throw new Error('project checkout not found');
    return readSharedProjectFile(dir);
  }
  async function saveShared(dir: string, text: string | null) {
    const file = sharedFile(dir);
    if (text !== null) return atomic(file, text);
    await fs.rm(file, { force: true });
    await fs.rmdir(path.dirname(file)).catch(() => undefined);
  }
  async function includeNotes(id: string | undefined, doc: SharedProjectDocument) {
    if ((await load(id)).notesTodosInRepository === true) doc.notesTodosInRepository = true;
    return doc;
  }
  const readSetup = async (id?: string) => includeNotes(id, (await personal.readSetup(id)).document);
  async function merged(id: string | undefined, doc: SharedProjectDocument) {
    const dir = checkout(id, doc);
    return setup.mergeProjectSetup(setup.projectSetupViewOf(doc), dir ? await readSharedProjectFile(dir) : missing);
  }
  const updateProjectSetup: Runtime['updateProjectSetup'] = async (project, patch) => {
    const stored = setup.projectSetupPatchToStored(patch);
    const id = sanitizeProjectID(project);
    return personal.withSetupWriteLock(id, storage => lock(id, async () => {
      const { document, inCheckout } = await personal.readSetupOfStorage(storage, id);
      const raw = await load(id);
      const doc: SharedProjectDocument = { ...document, ...stored };
      for (const [key, value] of Object.entries(stored)) if (value === undefined) delete doc[key];
      const previous = raw.notesTodosInRepository === true;
      const enabled = Object.hasOwn(stored, 'notesTodosInRepository') ? stored.notesTodosInRepository === true : previous;
      if (enabled) doc.notesTodosInRepository = true;
      else delete doc.notesTodosInRepository;
      async function commit() {
        await personal.writeSetupOfStorage(storage, doc);
        if (!inCheckout && enabled === previous) return;
        delete raw.notesTodosInRepository;
        if (enabled) raw.notesTodosInRepository = true;
        await save(id, raw);
        if (inCheckout) await personal.removeSetupFromCheckoutUnlocked(id);
      }
      if (enabled !== previous && switchNotesTodosStorage) {
        await switchNotesTodosStorage(id, { enabled, file: notesFile(checkout(id, doc)), commit });
      } else await commit();
      return merged(id, doc);
    }));
  };
  const updateSharedProjectSetup: Runtime['updateSharedProjectSetup'] = (id, patch) =>
    personal.withSetupWriteLock(id, storage => lock(id, async () => {
      const { document, inCheckout } = await personal.readSetupOfStorage(storage, sanitizeProjectID(id));
      const dir = checkout(id, document);
      const current = await checkedShared(dir);
      if (current.status === 'invalid' && current.unread) throw new Error(current.reason);
      const next = setup.applySharedProjectSetupPatch(current.status === 'ok' ? current.config : setup.EMPTY_SHARED_PROJECT_CONFIG, patch);
      const fields = current.document ?? {};
      await saveShared(dir, setup.isSharedProjectConfigEmpty(next, fields) ? null : setup.serializeSharedProjectConfig(next, fields));
      const hash = setup.sharedTrustHashOf(next);
      const doc = { ...document };
      if (hash) doc.sharedTrust = { hash, trustedAt: Date.now() };
      else delete doc.sharedTrust;
      await personal.writeSetupOfStorage(storage, doc);
      if (inCheckout) await personal.removeSetupFromCheckoutUnlocked(sanitizeProjectID(id));
      return merged(id, await includeNotes(id, doc));
    }));
  const updateSharedProjectEntry: Runtime['updateSharedProjectEntry'] = async (id, dir, key, mutate) => {
    if (setup.SHARED_SETUP_KEYS.includes(key)) throw new Error(`${key} belongs to the shared setup writer`);
    return lock(id, async () => {
      const shared = await checkedShared(dir);
      if (shared.status === 'invalid') throw Object.assign(
        new Error(`${setup.SHARED_CONFIG_RELATIVE_PATH} is invalid: ${shared.reason}`), { code: 'shared_config_invalid' });
      const doc: JsonObject = shared.status === 'ok' ? shared.document : { version: 1 };
      const current = Object.hasOwn(doc, key) ? doc[key] : undefined;
      const next = mutate(current);
      if (next === current) return current;
      const output = { ...doc };
      delete output[key];
      if (next !== undefined) setup.defineOwnEntry(output, key, next);
      await saveShared(dir, Object.keys(output).some(field => field !== 'version') ? JSON.stringify(output, null, 2) + '\n' : null);
      return next;
    });
  };
  function parseCleanup(value: JsonValue | ScheduledWorktreeCleanup) {
    const record = cleanup.parse(value);
    if (!path.isAbsolute(record.projectDirectory) || !path.isAbsolute(record.worktreeDirectory)) {
      throw new Error('Worktree cleanup directories must be absolute');
    }
    return record;
  }
  const listScheduledWorktreeCleanups: Runtime['listScheduledWorktreeCleanups'] = async () => {
    const records: ScheduledWorktreeCleanup[] = [];
    const files = await fs.readdir(root, { withFileTypes: true }).catch(error => {
      if (hasProperties(error) && error.code === 'ENOENT') return [];
      throw error;
    });
    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith('.json')) continue;
      try {
        const doc = await read(path.join(root, file.name), ['ENOENT']);
        const values = doc?.scheduledWorktreeCleanups ?? [];
        if (!Array.isArray(values) && !isString(values)) throw new TypeError('object is not iterable (cannot read property Symbol(Symbol.iterator))');
        for (const value of values) {
          try {
            const record = parseCleanup(value);
            if (path.basename(resolveProjectConfigPath(record.projectID)) !== file.name) {
              throw new Error('Cleanup record belongs to another project config');
            }
            records.push(record);
          } catch (error) { console.warn('[ScheduledTasks] invalid worktree cleanup record', file.name, message(error)); }
        }
      } catch (error) { console.warn('[ScheduledTasks] failed to read worktree cleanup records', file.name, message(error)); }
    }
    return records;
  };
  const sessionOf = (item: JsonValue) => isRecord(item) ? item.sessionID : undefined;
  const saveScheduledWorktreeCleanup: Runtime['saveScheduledWorktreeCleanup'] = (id, value) => lock(id, async () => {
    const record = parseCleanup({ ...value, projectID: id });
    const doc = await load(id);
    const records = doc.scheduledWorktreeCleanups ?? [];
    if (!Array.isArray(records)) throw new TypeError('records.filter is not a function');
    await save(id, { ...doc, scheduledWorktreeCleanups: [...records.filter(row => sessionOf(row) !== record.sessionID), record] });
    return record;
  });
  type Decision = ScheduledWorktreeCleanup | null | undefined;
  const change = <T extends Decision>(id: string, session: string, decide: (record: ScheduledWorktreeCleanup) => T | Promise<T>,
    signal?: AbortSignal) => lock(id, async () => {
    signal?.throwIfAborted();
    const doc: JsonObject = await load(id);
    signal?.throwIfAborted();
    const records = doc.scheduledWorktreeCleanups ?? [];
    if (!Array.isArray(records)) throw new TypeError('records.find is not a function');
    const raw = records.find(row => sessionOf(row) === session);
    if (!raw) return;
    const next = await decide(parseCleanup(raw));
    signal?.throwIfAborted();
    if (next === undefined) return;
    const remaining: (JsonValue | ScheduledWorktreeCleanup)[] = records.filter(row => sessionOf(row) !== session);
    if (next) remaining.push(next);
    const output: SharedProjectDocument = { ...doc, scheduledWorktreeCleanups: remaining };
    if (!remaining.length) delete output.scheduledWorktreeCleanups;
    await save(id, output);
    return next ?? true;
  });
  const finishScheduledWorktreeCleanup: Runtime['finishScheduledWorktreeCleanup'] = async (id, session, remove, { signal } = {}) => {
    signal?.throwIfAborted();
    if (!remove) return Boolean(await change(id, session, record => record.phase === 'removing' ? undefined : null, signal));
    const ownerInstance = await readProcessInstance(process.pid);
    if (!ownerInstance) throw new Error('Cannot identify the worktree cleanup owner');
    let resuming = false;
    const claimed = await change<ScheduledWorktreeCleanup | undefined>(id, session, async record => {
      resuming = record.phase === 'removing';
      if (resuming && record.ownerInstance && await readProcessInstance(record.ownerPID) === record.ownerInstance) return;
      return { ...record, phase: 'removing', ownerPID: process.pid, ownerInstance };
    }, signal);
    if (!claimed) return false;
    try {
      signal?.throwIfAborted();
      await remove(claimed, resuming);
      await change(id, session, () => null, signal);
    } catch (error) {
      await change(id, session, record => ({ ...record, ownerPID: 0 }));
      throw error;
    }
    return true;
  };
  return {
    ...sync.methods, deletedTasks, resolveProjectConfigPath, resolveSetupPath: personal.resolveSetupPath,
    adoptPersonalSetup: personal.adoptPersonalSetup, readSharedProjectFile, updateProjectSetup, updateSharedProjectSetup,
    updateSharedProjectEntry, readProjectSetup: async id => merged(id, await readSetup(id)),
    async resolveSharedPlansDir(id) {
      const dir = checkout(id, await readSetup(id));
      return dir ? resolvePlansDirectory(fs, path, dir, setup.sharedPlansDirOf(await readSharedProjectFile(dir))) : null;
    },
    async resolveNotesTodosFile(id) {
      const doc = await readSetup(id);
      if (doc.notesTodosInRepository !== true) return null;
      const file = notesFile(checkout(id, doc));
      if (!file) throw new Error('project checkout not found');
      return file;
    },
    listScheduledTasks: async id => (await snapshot(id)).scheduledTasks,
    upsertScheduledTask, deleteScheduledTask, updateScheduledTaskStateIf,
    updateScheduledTaskState: (id, task, patch, resolvePatch) =>
      updateScheduledTaskStateIf(id, task, () => true, patch, resolvePatch ? { resolvePatch } : undefined),
    listScheduledWorktreeCleanups, saveScheduledWorktreeCleanup, finishScheduledWorktreeCleanup, reconcileLoopTasks,
    setLoopApproval: (id, file, fingerprint) => lock(id, async () => {
      const doc = await load(id);
      const loopApprovals = { ...approvals(doc) };
      if (fingerprint) loopApprovals[file] = fingerprint;
      else delete loopApprovals[file];
      await save(id, { ...doc, version: 1, loopApprovals });
    }),
    isLoopCheckApproved: async (id, file, check) => isLoopCheckApproved(file, check, approvals(await load(id))),
  };
};

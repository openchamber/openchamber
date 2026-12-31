import { existsSync, promises as fs } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/service.js';
import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskWriteOptions } from '../projects/contracts.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { OpenChamberControlError as Refusal } from '../openchamber-control/error.js';
import { assertTaskTextWithinLimits } from '../projects/task-text-limits.js';
import { asNonEmptyString, isBoolean, isRecord } from '../shared/guards.js';
import { discoverLoopFiles, loopFingerprint, parseLoopDefinition, setLoopFileEnabled } from './loops.js';
import { personalLoopNeedsApproval, withLoopFileWriteLock } from './personal-loop-files.js';
export type { ScheduledTaskRunHint, ScheduledTaskRunResponse, ScheduledTaskSaveHint, ScheduledTaskServiceDependencies } from '../../../contracts/lib/scheduled-tasks/service.js';

type Service = ReturnType<typeof API.createScheduledTaskService>;
type Model = { providerID: string; modelID: string };
const projectOf = binding<(matches: (string | null)[], task: string, error: typeof Refusal) => string>('mqSchedule.projectOf');
const modelOf = binding<(input: ScheduledTaskInput['execution'], previous: ScheduledTask['execution'] | undefined) => Model | null>('mqSchedule.namedModel');
const validate = binding<(catalog: Awaited<ReturnType<NonNullable<API.ScheduledTaskServiceDependencies['readModelCatalog']>>>, model: Model, error: typeof Refusal) => void>('mqSchedule.knownModel');
const guard = binding<(basedOn: ScheduledTask | undefined, current: ScheduledTask | null, same: typeof isDeepStrictEqual, error: typeof Refusal) => void>('mqSchedule.saveGuard');
const change = binding<(previous: ScheduledTask | null, next: ScheduledTaskInput, validate: boolean) => boolean>('mqSchedule.taskChange');
const response = binding<(result: Awaited<ReturnType<API.ScheduledTaskServiceDependencies['scheduledTasksRuntime']['runNow']>>, error: typeof Refusal) => API.ScheduledTaskRunResponse>('mqSchedule.runResponse');
function required(value: string | null | undefined, key: string) {
  const text = asNonEmptyString(value);
  if (!text) throw new Refusal(`${key} is required`, 400);
  return text;
}
async function assertRemovable(task: ScheduledTask | null) {
  if (!task?.loopFile) return;
  await directoryReachability.assertReachable(dirname(task.loopFile));
  if (existsSync(task.loopFile)) throw new Refusal('Loop task is managed by its .agents/loops markdown file; delete the file to remove the task', 400);
}

export const createScheduledTaskService: typeof API.createScheduledTaskService = deps => {
  const { projectConfigRuntime: store, scheduledTasksRuntime: scheduler, chatsScope: chats, readSettingsFromDiskMigrated,
    sanitizeProjects, readModelCatalog, resolvePrimaryWorktreeRoot } = deps;
  const listProjects = async () => sanitizeProjects((await readSettingsFromDiskMigrated())?.projects || []);
  const ids = async () => [...(await listProjects()).map(p => p.id), ...chats ? [chats.id] : []];
  const read = async (id: string, key: ScheduledTaskInput['id']) => (await store.listScheduledTasks(id)).find(t => t.id === key) ?? null;
  async function project(raw: string | null) {
    const value = required(raw, 'projectId');
    const id = chats ? chats.toStorageID(value) : value;
    const found = (await listProjects()).find(row => row.id === id);
    if (found) return found;
    if (chats && id === chats.id) return { id, path: chats.root };
    throw new Refusal('Project not found', 404);
  }
  function owned(task: ScheduledTask | null) {
    if (task && !store.ownsScheduledTask(task)) throw new Refusal('This task belongs to another machine', 409);
  }
  const resolveExecutionDirectory: Service['resolveExecutionDirectory'] = async (key, session, options) => {
    const row = await project(key);
    if (!session) return row.path;
    try { return (await scheduler.validateTarget(row.id, session)).directory; }
    catch (error) { if (!options?.tolerateMissingTarget) throw error; return null; }
  };
  async function checkModel(id: string, task: Pick<ScheduledTaskInput, 'execution' | 'targetSessionId'>, previous?: ScheduledTask | null, dir?: string) {
    const model = modelOf(task.execution, previous?.execution);
    if (!model || !readModelCatalog) return;
    const path = dir ?? await resolveExecutionDirectory(id, task.targetSessionId, { tolerateMissingTarget: true });
    if (path !== null) validate(await readModelCatalog(path), model, Refusal);
  }
  async function loop(raw: string | null, key: string | null) {
    const { id } = await project(raw);
    const taskId = required(key, 'taskId');
    const task = (await scheduler.syncProject(id)).find(t => t?.id === taskId);
    if (!task) throw new Refusal('Task not found', 404);
    const file = task.loopFile;
    if (!file) throw new Refusal('Task is not managed by a loop file', 400);
    await directoryReachability.assertReachable(dirname(file));
    if (!existsSync(file)) throw new Refusal('Loop file not found', 404);
    return { id, file, task };
  }
  const setLoopEnabled: Service['setLoopEnabled'] = async (raw, key, enabled, mayWrite) => {
    if (!isBoolean(enabled)) throw new Refusal('enabled must be a boolean', 400);
    const { id, file, task } = await loop(raw, key);
    const parse = () => enabled ? parseLoopDefinition(file) : null;
    const initial = parse();
    if (initial) await checkModel(id, { execution: initial.execution });
    const checked = initial && loopFingerprint(initial);
    await withLoopFileWriteLock(file, async () => {
      await mayWrite?.(file);
      const next = parse();
      if ((next && loopFingerprint(next)) !== checked) throw new Refusal(`"${task.name}" changed while it was being turned on. Try again.`, 409);
      try {
        if (!setLoopFileEnabled(file, enabled)) throw new Refusal('Loop file must be valid before changing its enabled state', 400);
      } catch (error) {
        if (error instanceof Refusal) throw error;
        throw new Refusal(error instanceof Error ? error.message : 'Failed to update loop file', 500);
      }
      await store.setLoopApproval(id, file, checked);
    });
    return (await scheduler.syncProject(id)).find(t => t.id === key) ?? null;
  };
  const upsert: Service['upsert'] = async (raw, input, hint) => {
    const { id } = await project(raw);
    if (!input || (!isRecord(input) && !Array.isArray(input))) throw new Refusal('task payload is required', 400);
    try { assertTaskTextWithinLimits(input); }
    catch (error) { throw new Refusal(error instanceof Error ? error.message : 'Task text is too long', 400); }
    const previous = input.id ? await read(id, input.id) : null;
    const directory = change(previous, input, true) ? (await scheduler.validateTarget(id, input.targetSessionId)).directory : undefined;
    await checkModel(id, input, previous, directory);
    const options: ScheduledTaskWriteOptions = {};
    if (hint?.origin) options.origin = hint.origin;
    if (hint?.basedOn || hint?.recheck) options.guard = async stored => {
      await hint.recheck?.();
      if (hint.fromHub) owned(stored);
      guard(hint.basedOn, stored, isDeepStrictEqual, Refusal);
    };
    let saved;
    try { saved = await store.upsertScheduledTask(id, input, ...hint ? [options] : []); }
    catch (error) {
      if (error instanceof Refusal) throw error;
      const message = error instanceof Error ? error.message : 'Failed to save scheduled task';
      throw new Refusal(message, /required|invalid/i.test(message) ? 400 : 500);
    }
    if (change(previous, saved.task, false)) await scheduler.cancelWaitingPrompt(id, input.id);
    await scheduler.syncProject(id);
    const tasks = await store.listScheduledTasks(id);
    return { tasks, task: tasks.find(t => t.id === saved.task.id) ?? saved.task, created: saved.created };
  };
  return {
    async assertPeerAccess(id, taskId, target, trusted) {
      if (!await trusted?.((await project(id)).path)) throw new Refusal('Trust this project on the selected machine before using its scheduler', 403);
      const task = taskId ? await read(id, taskId) : null;
      owned(task);
      const session = target === undefined ? task?.targetSessionId : target;
      if (!session) return;
      const dir = await resolveExecutionDirectory(id, session);
      if (!dir || !await trusted?.(dir)) throw new Refusal('Trust the scheduled session folder on the selected machine', 403);
    },
    listProjects,
    async projectOfTask(taskId) { return projectOf(await Promise.all((await ids()).map(async id => await read(id, taskId) ? id : null)), taskId, Refusal); },
    async resolveProjectID({ projectId, directory } = {}) {
      const id = asNonEmptyString(projectId);
      const dir = asNonEmptyString(directory);
      if (id && dir) throw new Refusal('Provide only one of projectId or directory', 400);
      if (id) return (await project(id)).id;
      const path = resolve(required(dir, 'projectId or directory'));
      const projects = await listProjects();
      const find = (root: string) => projects.find(p => p.path && resolve(p.path) === root);
      const direct = find(path);
      if (direct) return direct.id;
      if (chats?.contains(path)) return chats.id;
      try {
        const root = asNonEmptyString((await resolvePrimaryWorktreeRoot?.(path))?.root);
        const owner = root && find(resolve(root));
        if (owner) return owner.id;
      } catch { void 0; }
      throw new Refusal(`Project not found for directory: ${path}`, 404);
    },
    resolveExecutionDirectory,
    list: async raw => scheduler.syncProject((await project(raw)).id),
    upsert,
    async remove(raw, key, hint) {
      const { id } = await project(raw);
      const task = required(key, 'taskId');
      await assertRemovable(await read(id, task));
      const result = await store.deleteScheduledTask(id, task, { ...hint?.origin && { origin: hint.origin }, async guard(stored) {
        if (hint?.recheck) { await hint.recheck(); if (hint.fromHub) owned(stored); }
        await assertRemovable(stored);
      } });
      if (!result.deleted) throw new Refusal('Task not found', 404);
      await scheduler.cancelWaitingPrompt?.(id, task);
      await scheduler.syncProject(id);
      return store.listScheduledTasks(id);
    },
    async run(raw, key, hint) {
      const { id } = await project(raw);
      const task = required(key, 'taskId');
      type RefusalState = { cause?: unknown };
      const refusal: RefusalState = {};
      async function mayStart() {
        try {
          await hint?.recheck?.();
          const stored = await read(id, task);
          if (!stored) throw new Refusal('Task not found or disabled', 404);
          if (hint?.fromHub) owned(stored);
          return true;
        } catch (error) { refusal.cause = error; return false; }
      }
      if (hint?.recheck && !await mayStart()) throw refusal.cause;
      const result = await scheduler.runNow(id, task, hint?.recheck ? mayStart : undefined, hint?.restoreArchived === true);
      if ('cause' in refusal) throw refusal.cause;
      return response(result, Refusal);
    },
    async setEnabled(raw, key, enabled, caller = {}) {
      const { id, path } = await project(raw);
      const task = (await scheduler.syncProject(id)).find(t => t?.id === key);
      if (!task) throw new Refusal('Task not found', 404);
      if (!task.loopFile) return (await upsert(id, { ...task, state: undefined, enabled }, { basedOn: task, ...caller })).task;
      if (task.enabled === enabled) return task;
      await directoryReachability.assertReachable(dirname(task.loopFile));
      if (enabled) await directoryReachability.assertReachable(path);
      const check = async (file: string) => {
        await caller.recheck?.();
        if (!enabled) return;
        if (discoverLoopFiles(path).some(row => row.scope === 'project' && row.filePath === file)) throw new Refusal(`"${task.name}" comes from this repository. Enable it in Scheduled tasks.`, 409);
        if (caller.fromHub && personalLoopNeedsApproval(file)) throw new Refusal(`"${task.name}" came from another device and needs this machine's approval. Enable it in Scheduled tasks on this machine.`, 409, { code: 'approve_on_machine' });
      };
      await check(task.loopFile);
      return setLoopEnabled(id, task.id, enabled, check);
    },
    setLoopEnabled,
    async removeLoopFile(raw, key) {
      const { id, file } = await loop(raw, key);
      try { await withLoopFileWriteLock(file, () => fs.unlink(file)); }
      catch (error) { throw new Refusal(error instanceof Error ? error.message : 'Failed to delete loop file', 500); }
      return scheduler.syncProject(id);
    },
    status: async () => scheduler.getStatus(),
    async counts() {
      const result = await Promise.all((await ids()).map(async id => {
        try { return [[chats ? chats.toPublicID(id) : id, (await store.listScheduledTasks(id)).length] as const]; }
        catch (error) { console.warn('[ScheduledTasks] failed to count tasks of a project:', error); return []; }
      }));
      return Object.fromEntries(result.flat());
    },
  };
};

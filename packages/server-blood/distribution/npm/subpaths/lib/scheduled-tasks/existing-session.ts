import { isRecord, isString } from '../shared/guards.js';
import { resolve } from 'node:path';
import type * as API from '../../../contracts/lib/scheduled-tasks/existing-session.js';
import type { ScheduledTask, ScheduledTaskStatePatch, ScheduledTaskStatus } from '../projects/contracts.js';
import { binding } from '../../native.js';
import { OpenChamberControlError as Refusal, controlErrorFields } from '../openchamber-control/error.js';
import { sessionParentId } from '../session-lineage.js';
import { expandSnippets } from '../snippets/snippets.js';
import { sameSchedule } from './next-run.js';
import { retryNote, type AdmissionClaim } from './once-delivery.js';
import { assertAgentAvailable } from './session-defaults.js';
import { checkDigestOf, forgetCheckDigest, isCommandPrompt, runTaskCheck, skipUnchanged, withCheckContext } from './run-check.js';
export type { EligibleScheduledTarget, ExistingSessionDependencies, ExistingSessionTaskRunEvent, ScheduledTaskProvenance } from '../../../contracts/lib/scheduled-tasks/existing-session.js';

type Dependencies = API.ExistingSessionDependencies;
type Target = Awaited<ReturnType<ReturnType<typeof API.createExistingSessionTasks>['validateTarget']>>;
type Projects = Awaited<ReturnType<Dependencies['listProjects']>>;
type Admission = { cancelled: boolean };
type TaskTarget = Parameters<ReturnType<typeof API.createExistingSessionTasks>['validateTarget']>[1];
const target = binding<{
  (raw: TaskTarget, error: typeof Refusal, archived?: boolean, restore?: boolean): string;
  (raw: TaskTarget, error: typeof Refusal, archived: boolean | undefined, restore: boolean, session: Target['session'] | null): boolean;
}>('mqSchedule.target');
const owner = binding<(projects: Projects, project: string, dir: string, normalize: typeof resolve) => string | false | null>('mqSchedule.owner');
const current = binding<(row: ScheduledTask | undefined, session: string, scheduled: boolean | undefined, error: typeof Refusal) => void>('mqSchedule.currentTask');
const admit = binding<(candidate: ScheduledTask, original: ScheduledTask, lock: Admission, scheduled: boolean, same?: typeof sameSchedule, due?: number, claim?: AdmissionClaim) => boolean>('mqSchedule.admit');
const payload = binding<(id: string, task: ScheduledTask, scheduled: boolean, prompt: string, context: string | null, command: typeof isCommandPrompt, decorate: typeof withCheckContext) => object>('mqSchedule.taskItem');
const queued = binding<(timestamp: number, digest: string | undefined, session: string | undefined, updated: number, claim: AdmissionClaim, due?: number) => ScheduledTaskStatePatch>('mqSchedule.admittedState');
const warn = (cause: unknown) => console.warn('[scheduled-tasks] admission failure state write failed:', controlErrorFields(cause)?.message);
function sameDirectory(expected: string, actual: string) {
  if (actual !== expected) throw new Refusal('Scheduled target moved', 409);
}

export const createExistingSessionTasks: typeof API.createExistingSessionTasks = deps => {
  const { projectConfigRuntime: store, messageQueueRuntime: queue, createClient, listProjects, chatsScope, sessionArchive: archive,
    resolvePrimaryWorktreeRoot, isTrustedDirectory, waitForOpenCodeReady, runCheckCommand, assertCheckAllowed, emitTaskRunEvent } = deps;
  const active = new Map<string, Admission>();
  const read = async (project: string, id: string) => (await store.listScheduledTasks(project)).find(t => t.id === id);
  async function belongs(projects: Projects, id: string, dir: string, strict: boolean) {
    const path = resolve(dir);
    const root = owner(projects, id, path, resolve);
    if (root === false) {
      if (strict) throw new Refusal('Scheduled target belongs to another project', 409);
      return false;
    }
    if (chatsScope?.id === id) return chatsScope.contains(dir);
    if (!root || root === path) return Boolean(root);
    const primary = await resolvePrimaryWorktreeRoot?.(dir);
    return Boolean(primary?.root && resolve(primary.root) === root);
  }
  async function inspect(project: string, raw: TaskTarget, restore = false): Promise<Target> {
    const id = target(raw, Refusal);
    const held = await archive?.isArchived(id);
    target(id, Refusal, held, restore);
    let session;
    try { session = await createClient('').session.get({ sessionID: id }); } catch (error) {
      const fields = controlErrorFields(error);
      if (fields?.status === 404 || fields?.statusCode === 404 || (fields && 'name' in fields && fields.name === 'NotFoundError')) throw new Refusal('Scheduled target not found', 404);
      throw error;
    }
    const archived = target(id, Refusal, held, restore, session ?? null);
    const projects = await listProjects();
    const directory = session.location?.directory;
    if (!directory) throw new Refusal('Scheduled target has no directory', 409);
    if (!await belongs(projects, project, directory, true)) throw new Refusal('Scheduled target is outside the task project', 409);
    if (isTrustedDirectory && !await isTrustedDirectory(directory)) throw new Refusal('Trust the scheduled session folder on this machine', 403);
    return { session, directory, archived };
  }
  async function unarchive(project: string, id: string, directory: string, allowed: () => Promise<boolean>) {
    const outcome = archive ? await archive.unarchiveIf(id, async () => {
      const row = await inspect(project, id, true);
      sameDirectory(directory, row.directory);
      const parent = row.archived && sessionParentId(row.session);
      if (parent) {
        const info = await createClient('').session.get({ sessionID: parent }).catch(() => null);
        const state = info?.id === parent ? await archive.archiveState(parent) : 'unknown';
        if (state === 'archived') throw new Refusal('Parent session is archived; child session remains archived', 409);
        if (state !== 'active') throw new Refusal('Parent session is missing or could not be read; child session remains archived', 409);
      }
      return allowed();
    }) : 'failed';
    if (outcome === 'refused') return false;
    if (outcome === 'failed') throw new Refusal('Scheduled target could not be restored from the archive', 409);
    sameDirectory(directory, (await inspect(project, id)).directory);
    return allowed();
  }
  async function record(projectID: string, taskID: string, status: ScheduledTaskStatus, cause?: unknown, at?: number, extra?: ScheduledTaskStatePatch) {
    const { task } = await store.updateScheduledTaskState(projectID, taskID, { lastStatus: status, lastError: cause || undefined,
      updatedAt: Date.now(), ...extra, ...at !== undefined && { lastRunAt: at } });
    emitTaskRunEvent?.({ projectID, taskID, status, ranAt: Date.now(), sessionID: task?.state?.lastSessionId });
    return task;
  }
  return {
    validateTarget: (project, id) => inspect(project, id),
    async listEligibleTargets(project, candidates) {
      const projects = await listProjects();
      const scope = chatsScope ? chatsScope.toStorageID(project) : project;
      const cache = new Map<string, Promise<boolean>>();
      const result: API.EligibleScheduledTarget[] = [];
      for (const row of Array.isArray(candidates) ? candidates : []) {
        if (!isRecord(row) || !('sessionId' in row) || !('directory' in row)) continue;
        const sessionId = isString(row.sessionId) && row.sessionId.trim();
        const directory = isString(row.directory) && row.directory.trim();
        if (!sessionId || !directory || await archive?.isArchived(sessionId)) continue;
        const key = resolve(directory);
        if (!cache.has(key)) cache.set(key, belongs(projects, scope, directory, false));
        if (await cache.get(key)) result.push({ sessionId, directory });
      }
      return result;
    },
    async run(project, task, reason, due, claim = {}, mayStart, restore = false) {
      const at = Date.now();
      const key = `${project}:${task.id}`;
      const duplicate = 'task is already queued';
      if (active.has(key)) {
        await record(project, task.id, 'skipped', duplicate).catch(warn);
        return { ok: false, queued: true, error: duplicate };
      }
      const lock = { cancelled: false };
      active.set(key, lock);
      const scheduled = reason === 'scheduled';
      const eligible = (candidate: ScheduledTask) => admit(candidate, task, lock, scheduled);
      const refresh = async () => {
        if (mayStart && !await mayStart()) return null;
        const stored = await read(project, task.id);
        return stored && eligible(stored) ? stored : null;
      };
      const skipped = { ok: false, skipped: true };
      let inserted = false;
      try {
        if (scheduled) {
          const result = await store.updateScheduledTaskStateIf(project, task.id, row => admit(row, task, lock, true, sameSchedule, due, claim),
            { lastScheduledFor: due, waitingForFolder: undefined, nextRunAt: undefined, ...claim });
          if (!result.updated) return { ...skipped, task: result.task };
          task = result.task ?? task;
        }
        if (waitForOpenCodeReady) await waitForOpenCodeReady(10000, 250);
        if (lock.cancelled) return skipped;
        const { session, directory, archived } = await inspect(project, task.targetSessionId, restore);
        if (!await refresh()) return skipped;
        let context: string | null = null;
        let digest: string | undefined;
        if (task.execution.check) {
          if (!runCheckCommand) throw new Refusal('Scheduled task checks are unavailable on this server', 503);
          await assertCheckAllowed?.(project, task);
          if (lock.cancelled) return skipped;
          const check = await runTaskCheck(runCheckCommand, task.execution.check, directory);
          const stored = await refresh();
          if (!stored) return skipped;
          const outcome = skipUnchanged(check, task, stored.state.lastCheckDigest);
          if (outcome.kind === 'skip') {
            const updated = await record(project, task.id, 'skipped', outcome.reason, at, forgetCheckDigest(outcome));
            return { ok: false, status: 'skipped', error: outcome.reason, task: updated };
          }
          if (outcome.kind === 'error') throw new Refusal(outcome.reason, 422);
          context = outcome.context;
          digest = checkDigestOf(task, outcome.output);
        }
        if (archived && !await unarchive(project, session.id, directory, async () => Boolean(await refresh()))) return skipped;
        const text = expandSnippets(task.execution.prompt, directory);
        await queue.enqueue(task.targetSessionId, directory, payload(project, task, scheduled, text, context, isCommandPrompt, withCheckContext));
        inserted = true;
        const patch = queued(at, digest, task.targetSessionId, Date.now(), claim, due);
        const result = await store.updateScheduledTaskStateIf(project, task.id, eligible, patch, { resolvePatch(stored) {
          if (sameSchedule(stored, task)) return patch;
          const { lastScheduledFor: _last, nextRunAt: _next, sendRetry: _retry, ...outcome } = patch;
          return outcome;
        } });
        if (!result.updated || lock.cancelled) { await queue.cancelScheduledTask(project, task.id); return skipped; }
        emitTaskRunEvent?.({ projectID: project, taskID: task.id, status: 'queued', ranAt: Date.now(), sessionID: task.targetSessionId });
        return { ok: true, task: result.task, sessionID: task.targetSessionId, directory };
      } catch (error) {
        if (inserted) await queue.cancelScheduledTask(project, task.id);
        if (lock.cancelled) return skipped;
        const fields = controlErrorFields(error);
        if (!fields) throw new TypeError(`Cannot read properties of ${error} (reading 'message')`);
        const conflict = fields.status === 409 && fields.message === duplicate;
        const updated = await record(project, task.id, conflict ? 'skipped' : 'failed', fields.message, at).catch(cause => { warn(cause); return task; });
        return { ok: false, queued: conflict, error: fields.message, statusCode: fields.statusCode ?? fields.status, task: updated };
      } finally { active.delete(key); }
    },
    async beforeSend(id, directory, item) {
      const { projectId, taskId, scheduled } = item.scheduledTask;
      const validate = async () => sameDirectory(directory, (await inspect(projectId, id)).directory);
      current(await read(projectId, taskId), id, scheduled, Refusal);
      await validate();
      if (item.sendConfig.agent) {
        try { await assertAgentAvailable(createClient(directory), item.sendConfig.agent); } finally { await validate(); }
      }
      current(await read(projectId, taskId), id, scheduled, Refusal);
    },
    pendingAdmissions: () => active.size,
    result: ({ projectId, taskId }, status, cause) => record(projectId, taskId, status,
      status === 'queued' && cause ? retryNote(String(cause)) : cause, undefined,
      status === 'failed' || status === 'cancelled' ? { lastCheckDigest: undefined } : {}),
    cancel(project, id) {
      const lock = isString(id) && active.get(`${project}:${id}`);
      if (lock) lock.cancelled = true;
      return queue.cancelScheduledTask(project, id);
    },
  };
};

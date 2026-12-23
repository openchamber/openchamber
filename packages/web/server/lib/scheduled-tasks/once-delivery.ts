import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskStatePatch, ScheduledTaskStatus, ScheduledTaskStore } from '../projects/contracts.js';
import type { DueMs } from './folder-wait.js';
import { isDeepStrictEqual } from 'node:util';
import { sameSchedule } from './next-run.js';

const MAX_ATTEMPTS = 10;
const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;
const ATTEMPT_LEASE_MS = 120_000;

const MAX_CONSUME_READS = 5;

class TaskChangedError extends Error {}

const definitionOf = (task: ScheduledTask) => ({ ...task, state: undefined });

const retryDelayMs = (attempts: number) => Math.min(FIRST_RETRY_MS * 2 ** Math.max(attempts - 1, 0), MAX_RETRY_MS);

export const retryNote = (reason: string) => `${(reason || 'The prompt was not sent').replace(/[.\s]+$/, '')}. Trying again.`;

export type AdmissionClaim = Pick<ScheduledTask['state'], 'sendRetry' | 'nextRunAt'>;

interface AdmissionResult {
  ok: boolean;
  skipped?: boolean;
  queued?: boolean;
  status?: string;
  error?: unknown;
  task?: ScheduledTask | null;
}

export interface OnceDeliveryOptions {
  store: Pick<ScheduledTaskStore, 'listScheduledTasks' | 'updateScheduledTaskState' | 'updateScheduledTaskStateIf' | 'upsertScheduledTask'>;
  dueMsOf: DueMs;
  maxAttempts?: number | undefined;
  delayMs?: ((attempts: number) => number) | undefined;
  leaseMs?: number | undefined;
  taskOf: (projectID: string, taskID: string) => ScheduledTask | undefined;
  arm: (projectID: string, taskID: string, delayMs: number, fire: () => void) => void;
  disarm: (projectID: string, taskID: string) => void;
  run: (projectID: string, taskID: string, due: number) => void;
  remember: (projectID: string, task: ScheduledTask) => void;
  cancelQueued: (projectID: string, taskID: ScheduledTaskInput['id']) => Promise<void> | undefined;
  emitQueued: (projectID: string, taskID: string) => void;
  warn: (message: string, details: { projectID: string; taskID: string; error: string }) => void;
}

export const createOnceDelivery = ({ store, dueMsOf, maxAttempts = MAX_ATTEMPTS, delayMs = retryDelayMs, leaseMs = ATTEMPT_LEASE_MS, taskOf, arm, disarm, run, remember, cancelQueued, emitQueued, warn }: OnceDeliveryOptions) => {
  const admitting = new Set<string>();
  const waits = (task: ScheduledTask, due: number) => task.enabled && task.schedule.kind === 'once' && dueMsOf(task) === due;

  const pendingFor = (task: ScheduledTask): number | null => {
    const due = task.state?.sendRetry?.due;
    return due !== undefined && waits(task, due) ? due : null;
  };

  const staleRetryPatch = (task: ScheduledTask): ScheduledTaskStatePatch => {
    if (task.state?.sendRetry === undefined || pendingFor(task) !== null) return {};
    return task.state.lastStatus === 'queued'
      ? { sendRetry: undefined, lastStatus: 'idle', lastError: undefined }
      : { sendRetry: undefined };
  };

  const consume = async (projectID: string, task: ScheduledTask, reads = 1): Promise<ScheduledTask> => {
    try {
      const current = (await store.listScheduledTasks(projectID)).find((entry) => entry.id === task.id);
      if (!current?.enabled || !sameSchedule(current, task)) return current ?? task;
      const guard = (existing: ScheduledTask | null) => {
        if (!existing || !isDeepStrictEqual(definitionOf(existing), definitionOf(current))) throw new TaskChangedError('The task changed while its run was being recorded');
      };
      const consumed = await store.upsertScheduledTask(projectID, { ...current, enabled: false, state: { ...current.state, nextRunAt: undefined } }, { consumedOnce: true, guard });
      remember(projectID, consumed.task);
      return consumed.task || task;
    } catch (consumeError) {
      if (consumeError instanceof TaskChangedError && reads < MAX_CONSUME_READS) return consume(projectID, task, reads + 1);
      warn('[ScheduledTasks] failed to consume one-time task', {
        projectID,
        taskID: task.id,
        error: consumeError instanceof Error ? consumeError.message : String(consumeError),
      });
      return task;
    }
  };

  const retryOrFail = async (projectID: string, task: ScheduledTask, due: number, reason: string, unfinished = false) => {
    const attempts = task.state.sendRetry?.due === due ? task.state.sendRetry.attempts : 1;
    const exhausted = attempts >= maxAttempts;
    const retryAt = Date.now() + delayMs(attempts);
    const patch: ScheduledTaskStatePatch = exhausted
      ? { sendRetry: undefined, nextRunAt: undefined, lastStatus: 'failed', lastError: reason || undefined }
      : { sendRetry: { due, attempts }, nextRunAt: retryAt, lastStatus: 'queued', lastError: retryNote(reason), lastScheduledFor: undefined };
    const written = await store.updateScheduledTaskStateIf(projectID, task.id, (candidate) => waits(candidate, due)
      && (!unfinished || (candidate.state.sendRetry?.due === due && candidate.state.sendRetry.attempts === attempts
        && candidate.state.lastScheduledFor === due && (candidate.state.nextRunAt ?? 0) <= Date.now())), patch);
    if (written.task) remember(projectID, written.task);
    if (!written.task || !written.updated) {
      if (written.task) resume(projectID, written.task);
      return null;
    }
    if (exhausted) return consume(projectID, written.task);
    armRetry(projectID, task.id, due, retryAt);
    emitQueued(projectID, task.id);
    return written.task;
  };

  const armRetry = (projectID: string, taskID: string, due: number, at: number) => {
    arm(projectID, taskID, Math.max(0, at - Date.now()), () => {
      const task = taskOf(projectID, taskID);
      if (!task || pendingFor(task) !== due) return;
      if (task.state.lastScheduledFor !== due) run(projectID, taskID, due);
      else if (admitting.has(`${projectID}:${taskID}`)) armRetry(projectID, taskID, due, Date.now() + leaseMs);
      else retryOrFail(projectID, task, due, 'The last attempt did not finish', true).catch((error) => {
        warn('[ScheduledTasks] one-time task retry state write failed', { projectID, taskID, error: error instanceof Error ? error.message : String(error) });
        armRetry(projectID, taskID, due, Date.now() + leaseMs);
      });
    });
  };

  const resume = (projectID: string, task: ScheduledTask) => {
    const due = pendingFor(task);
    if (due !== null) armRetry(projectID, task.id, due, task.state.nextRunAt ?? 0);
    return due !== null;
  };

  const attempt = async <Result extends AdmissionResult>(projectID: string, task: ScheduledTask, due: number, admit: (claimed: AdmissionClaim) => Promise<Result>, divertFailure: () => Promise<Result | null>): Promise<Result> => {
    const key = `${projectID}:${task.id}`;
    const attempts = (task.state.sendRetry?.due === due ? task.state.sendRetry.attempts : 0) + 1;
    admitting.add(key);
    let result: Result;
    try {
      result = await admit({ sendRetry: { due, attempts }, nextRunAt: Date.now() + leaseMs });
    } finally {
      admitting.delete(key);
    }
    if (result.status === 'skipped' && result.task) {
      await consume(projectID, task);
    } else if (!result.ok && !result.skipped && !result.queued) {
      const diverted = await divertFailure();
      if (diverted) return diverted;
      const settled = await retryOrFail(projectID, result.task ?? task, due, String(result.error ?? ''));
      if (settled) return { ...result, task: settled };
    } else if (result.task) {
      remember(projectID, result.task);
    }
    return result;
  };

  const settle = async (projectID: string, status: ScheduledTaskStatus, task: ScheduledTask | null) => {
    if (!task?.enabled || task.schedule.kind !== 'once' || status === 'queued') return task;
    const due = dueMsOf(task);
    return due !== null && task.state.lastScheduledFor === due ? consume(projectID, task) : task;
  };

  const cancel = async (projectID: string, taskID: ScheduledTaskInput['id']) => {
    await cancelQueued(projectID, taskID);
    const task = (await store.listScheduledTasks(projectID)).find((entry) => entry.id === taskID);
    if (!task?.state.sendRetry) return;
    disarm(projectID, task.id);
    const waiting = pendingFor(task) !== null;
    const cleared = await store.updateScheduledTaskState(projectID, task.id, {
      sendRetry: undefined, nextRunAt: undefined, lastStatus: 'cancelled', lastError: undefined,
    });
    if (waiting && cleared.task) await consume(projectID, cleared.task);
  };

  return { pendingFor, staleRetryPatch, consume, resume, attempt, settle, cancel };
};

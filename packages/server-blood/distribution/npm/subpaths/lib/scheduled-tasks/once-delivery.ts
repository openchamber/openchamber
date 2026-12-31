import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { sameSchedule } from './next-run.js';
import type { ScheduledTask, ScheduledTaskStatePatch } from '../projects/contracts.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/once-delivery.js';
export type { AdmissionClaim, OnceDeliveryOptions } from '../../../contracts/lib/scheduled-tasks/once-delivery.js';

type Delivery = ReturnType<typeof API.createOnceDelivery>;
type Due = API.OnceDeliveryOptions['dueMsOf'];
const waits = binding<(task: ScheduledTask, due: number, when: Due) => boolean>('tasks.waits');
const eligible = binding<(task: ScheduledTask, due: number, when: Due, expired: boolean, count: number) => boolean>('tasks.eligible');
const patch = binding<(reason: string, done: boolean, due: number, count: number, at: number) => ScheduledTaskStatePatch>('tasks.retryPatch');
export const retryNote = binding<typeof API.retryNote>('tasks.note');
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
class Changed extends Error {}

export const createOnceDelivery: typeof API.createOnceDelivery = deps => {
  const { store, dueMsOf, maxAttempts = 10, delayMs = count => Math.min(60000, 5000 * 2 ** Math.max(0, count - 1)),
    leaseMs = 120000, taskOf, arm, disarm, run, remember, cancelQueued, emitQueued, warn } = deps;
  const active = new Set<string>();
  const pendingFor: Delivery['pendingFor'] = task => {
    const due = task.state?.sendRetry?.due;
    return due !== undefined && waits(task, due, dueMsOf) ? due : null;
  };
  const consume: Delivery['consume'] = async (projectID, task, reads = 1) => {
    try {
      const current = (await store.listScheduledTasks(projectID)).find(row => row.id === task.id);
      if (!current?.enabled || !sameSchedule(current, task)) return current ?? task;
      const result = await store.upsertScheduledTask(projectID, {
        ...current, enabled: false, state: { ...current.state, nextRunAt: undefined },
      }, {
        consumedOnce: true,
        guard(existing) {
          if (!existing || !isDeepStrictEqual({ ...existing, state: undefined }, { ...current, state: undefined })) {
            throw new Changed('The task changed while its run was being recorded');
          }
        },
      });
      remember(projectID, result.task);
      return result.task || task;
    } catch (error) {
      if (error instanceof Changed && reads < 5) return consume(projectID, task, reads + 1);
      warn('[ScheduledTasks] failed to consume one-time task', { projectID, taskID: task.id, error: message(error) });
      return task;
    }
  };
  function schedule(projectID: string, taskID: string, due: number, at: number) {
    const extend = () => schedule(projectID, taskID, due, Date.now() + leaseMs);
    arm(projectID, taskID, Math.max(0, at - Date.now()), () => {
      const task = taskOf(projectID, taskID);
      if (!task || pendingFor(task) !== due) return;
      if (task.state.lastScheduledFor !== due) run(projectID, taskID, due);
      else if (active.has(`${projectID}:${taskID}`)) extend();
      else retry(projectID, task, due, 'The last attempt did not finish', true).catch(error => {
        warn('[ScheduledTasks] one-time task retry state write failed', { projectID, taskID, error: message(error) });
        extend();
      });
    });
  }
  const resume: Delivery['resume'] = (project, task) => {
    const due = pendingFor(task);
    if (due === null) return false;
    schedule(project, task.id, due, task.state.nextRunAt ?? 0);
    return true;
  };
  async function retry(project: string, task: ScheduledTask, due: number, reason: string, expired = false) {
    const previous = task.state.sendRetry;
    const count = previous?.due === due ? previous.attempts : 1;
    const done = count >= maxAttempts;
    const at = Date.now() + delayMs(count);
    const written = await store.updateScheduledTaskStateIf(project, task.id,
      row => eligible(row, due, dueMsOf, expired, count), patch(reason, done, due, count, at));
    if (written.task) remember(project, written.task);
    if (!written.updated || !written.task) {
      if (written.task) resume(project, written.task);
      return null;
    }
    if (done) return consume(project, written.task);
    schedule(project, task.id, due, at);
    emitQueued(project, task.id);
    return written.task;
  }
  return {
    pendingFor, consume, resume,
    staleRetryPatch(task) {
      if (task.state?.sendRetry === undefined || pendingFor(task) !== null) return {};
      return task.state.lastStatus === 'queued' ? { sendRetry: undefined, lastStatus: 'idle', lastError: undefined }
        : { sendRetry: undefined };
    },
    async attempt(project, task, due, admit, divert) {
      const key = `${project}:${task.id}`;
      const previous = task.state.sendRetry;
      const attempts = previous?.due === due ? previous.attempts + 1 : 1;
      active.add(key);
      let result;
      try { result = await admit({ sendRetry: { due, attempts }, nextRunAt: Date.now() + leaseMs }); }
      finally { active.delete(key); }
      if (result.status === 'skipped' && result.task) await consume(project, task);
      else if (!result.ok && !result.skipped && !result.queued) {
        const redirected = await divert();
        if (redirected) return redirected;
        const settled = await retry(project, result.task ?? task, due, String(result.error ?? ''));
        if (settled) return { ...result, task: settled };
      } else if (result.task) remember(project, result.task);
      return result;
    },
    async settle(project, status, task) {
      if (!task?.enabled || task.schedule.kind !== 'once' || status === 'queued') return task;
      const due = dueMsOf(task);
      return due !== null && task.state.lastScheduledFor === due ? consume(project, task) : task;
    },
    async cancel(project, id) {
      await cancelQueued(project, id);
      const task = (await store.listScheduledTasks(project)).find(row => row.id === id);
      if (!task?.state.sendRetry) return;
      disarm(project, task.id);
      const waiting = pendingFor(task) !== null;
      const result = await store.updateScheduledTaskState(project, task.id, {
        sendRetry: undefined, nextRunAt: undefined, lastStatus: 'cancelled', lastError: undefined,
      });
      if (waiting && result.task) await consume(project, result.task);
    },
  };
};

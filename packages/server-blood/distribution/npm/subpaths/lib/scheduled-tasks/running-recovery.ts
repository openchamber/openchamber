import { binding } from '../../native.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { computeNextRunAt, TASK_DUE_SLACK_MS } from './next-run.js';
import type { ScheduledTask } from '../projects/contracts.js';
import type { createRunningTaskRecovery as Create, RunningTaskRecoveryOptions } from '../../../contracts/lib/scheduled-tasks/running-recovery.js';
export type { RunningTaskRecoveryOptions } from '../../../contracts/lib/scheduled-tasks/running-recovery.js';

type State = ScheduledTask['state'];
const inspect = binding<(task: ScheduledTask, local: RunningTaskRecoveryOptions['isRunningLocally'],
  project: string, now: number, max: number) => boolean>('tasks.recovery');
const matches = binding<(task: ScheduledTask, owner: State['runningOwner'], start: State['lastRunAt'],
  scheduled: State['lastScheduledFor']) => boolean>('tasks.matches');
export const createRunningTaskRecovery: typeof Create = deps => {
  const { store, readProcessInstance, maxRunDurationMs, isRunningLocally, remember, logger } = deps;
  return {
    async readOwnOwner() {
      const pid = process.pid;
      try {
        const instance = await readProcessInstance(pid);
        if (instance) return { pid, instance };
      } catch { return { pid }; }
      return { pid };
    },
    async claimManualStart(project, task, at, runningOwner) {
      const patch = { lastRunAt: at, lastStatus: 'running', runningOwner, lastError: undefined, lastSessionId: undefined, updatedAt: at };
      const { loopFile, id } = task;
      if (!loopFile) {
        const result = await store.updateScheduledTaskState(project, id, patch);
        if (result.task) remember(project, result.task);
        return true;
      }
      const result = await store.updateScheduledTaskStateIf(project, id, row => row.loopFile === loopFile, patch);
      if (!result.task || !result.updated) return false;
      remember(project, result.task);
      return true;
    },
    async reconcile(projectID, task, now, owners) {
      if (!inspect(task, isRunningLocally, projectID, now, maxRunDurationMs)) return task;
      const { runningOwner: owner, lastRunAt, lastScheduledFor } = task.state;
      if (owner) {
        try {
          const pending = owners.get(owner.pid) ?? readProcessInstance(owner.pid);
          owners.set(owner.pid, pending);
          const instance = await pending;
          if (instance !== null && (!owner.instance || instance === owner.instance)) return task;
        } catch (error) {
          logger.warn?.('[ScheduledTasks] cannot verify running task owner; skipping', {
            projectID, taskID: task.id, ownerPID: owner.pid, error: controlErrorFields(error)?.message ?? error,
          });
          return task;
        }
      }
      const result = await store.updateScheduledTaskStateIf(projectID, task.id,
        row => matches(row, owner, lastRunAt, lastScheduledFor),
        { lastStatus: 'error', lastError: 'Scheduled task run was interrupted before completion' },
        { consumeOnce(row) {
          const due = computeNextRunAt(row, 0);
          return due !== null && typeof lastScheduledFor === 'number' && Number.isFinite(lastScheduledFor)
            && Math.abs(lastScheduledFor - due) <= TASK_DUE_SLACK_MS;
        } });
      if (result.task) remember(projectID, result.task);
      return result.task ?? task;
    },
  };
};

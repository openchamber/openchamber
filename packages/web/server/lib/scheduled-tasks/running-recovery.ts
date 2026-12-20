import { TASK_DUE_SLACK_MS, computeNextRunAt } from './next-run.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import type { ScheduledTask, ScheduledTaskStore } from '../projects/contracts.js';
import type { readProcessInstance as readProcessInstanceDefault } from './process-instance.js';

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);

export interface RunningTaskRecoveryOptions {
  store: Pick<ScheduledTaskStore, 'updateScheduledTaskState' | 'updateScheduledTaskStateIf'>;
  readProcessInstance: typeof readProcessInstanceDefault;
  maxRunDurationMs: number;
  isRunningLocally: (projectID: string, taskID: string) => boolean;
  remember: (projectID: string, task: ScheduledTask) => void;
  logger: Pick<Console, 'warn'>;
}

export const createRunningTaskRecovery = ({
  store,
  readProcessInstance,
  maxRunDurationMs,
  isRunningLocally,
  remember,
  logger,
}: RunningTaskRecoveryOptions) => {
  const readOwnOwner = async () => {
    try {
      const instance = await readProcessInstance(process.pid);
      return instance ? { pid: process.pid, instance } : { pid: process.pid };
    } catch {
      return { pid: process.pid };
    }
  };

  const claimManualStart = async (projectID: string, task: ScheduledTask, runStartedAt: number, runningOwner: ScheduledTask['state']['runningOwner']) => {
    const patch = {
      lastRunAt: runStartedAt, lastStatus: 'running', runningOwner,
      lastError: undefined, lastSessionId: undefined, updatedAt: runStartedAt,
    };
    const { loopFile } = task;
    if (!loopFile) {
      const started = await store.updateScheduledTaskState(projectID, task.id, patch);
      if (started.task) remember(projectID, started.task);
      return true;
    }
    const claim = await store.updateScheduledTaskStateIf(projectID, task.id, (candidate) => candidate.loopFile === loopFile, patch);
    if (!claim.task || !claim.updated) return false;
    remember(projectID, claim.task);
    return true;
  };

  const reconcile = async (
    projectID: string,
    task: ScheduledTask,
    nowMs: number,
    owners: Map<number, Promise<string | null>>,
  ): Promise<ScheduledTask> => {
    const owner = task.state.runningOwner;
    if (task.state.lastStatus !== 'running' || (!owner && task.targetSessionId)) return task;
    if (isRunningLocally(projectID, task.id)) return task;

    const { lastRunAt, lastScheduledFor } = task.state;
    if (owner) {
      try {
        const inspection = owners.get(owner.pid) ?? readProcessInstance(owner.pid);
        owners.set(owner.pid, inspection);
        const instance = await inspection;
        if (instance !== null && (!owner.instance || owner.instance === instance)) return task;
      } catch (error) {
        logger.warn?.('[ScheduledTasks] cannot verify running task owner; skipping', {
          projectID, taskID: task.id, ownerPID: owner.pid, error: controlErrorFields(error)?.message ?? error,
        });
        return task;
      }
    } else if (!isFiniteNumber(lastRunAt) || nowMs - lastRunAt <= maxRunDurationMs) {
      return task;
    }

    const consumeOnce = (candidate: ScheduledTask) => {
      const due = computeNextRunAt(candidate, 0);
      return due !== null && isFiniteNumber(lastScheduledFor) && Math.abs(lastScheduledFor - due) <= TASK_DUE_SLACK_MS;
    };
    const matchesInterrupted = (candidate: ScheduledTask) => (
      (owner !== undefined || !candidate.targetSessionId)
      && candidate.state.lastStatus === 'running'
      && candidate.state.lastRunAt === lastRunAt
      && candidate.state.lastScheduledFor === lastScheduledFor
      && candidate.state.runningOwner?.pid === owner?.pid
      && candidate.state.runningOwner?.instance === owner?.instance
    );
    const result = await store.updateScheduledTaskStateIf(projectID, task.id, matchesInterrupted, {
      lastStatus: 'error',
      lastError: 'Scheduled task run was interrupted before completion',
    }, { consumeOnce });
    if (result.task) remember(projectID, result.task);
    return result.task ?? task;
  };

  return { readOwnOwner, claimManualStart, reconcile };
};

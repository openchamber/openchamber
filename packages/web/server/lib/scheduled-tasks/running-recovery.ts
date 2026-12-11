import { TASK_DUE_SLACK_MS, computeNextRunAt } from './next-run.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import type { ScheduledTask, ScheduledTaskStatePatch, ScheduledTaskStore } from '../projects/contracts.js';
import type { readProcessInstance as readProcessInstanceDefault } from './process-instance.js';

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);

export interface RunningTaskRecoveryOptions {
  store: Pick<ScheduledTaskStore, 'updateScheduledTaskState' | 'updateScheduledTaskStateIf'>;
  readProcessInstance: typeof readProcessInstanceDefault;
  maxRunDurationMs: number;
  isRunningLocally: (projectID: string, taskID: string) => boolean;
  remember: (projectID: string, task: ScheduledTask) => void;
  consumeOnce: (projectID: string, task: ScheduledTask) => Promise<ScheduledTask>;
  logger: Pick<Console, 'warn'>;
}

export const createRunningTaskRecovery = ({
  store,
  readProcessInstance,
  maxRunDurationMs,
  isRunningLocally,
  remember,
  consumeOnce,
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

  const isOwnerAlive = async (
    owner: { pid: number; instance?: string | undefined },
    owners: Map<number, Promise<string | null>>,
    logContext: { projectID: string; taskID: string } | { sessionID: string },
    warnMessage = '[ScheduledTasks] cannot verify running task owner; skipping',
  ): Promise<'alive' | 'dead' | 'unknown'> => {
    if (!owner.instance || owner.pid <= 0) return 'unknown';
    try {
      if (!owners.has(owner.pid)) owners.set(owner.pid, readProcessInstance(owner.pid));
      return (await owners.get(owner.pid)) === owner.instance ? 'alive' : 'dead';
    } catch (error) {
      logger.warn?.(warnMessage, {
        ...logContext,
        ownerPID: owner.pid,
        error: controlErrorFields(error)?.message ?? error,
      });
      return 'unknown';
    }
  };

  const reconcile = async (
    projectID: string,
    task: ScheduledTask,
    nowMs: number,
    owners: Map<number, Promise<string | null>>,
  ): Promise<ScheduledTask> => {
    if (task.targetSessionId || task.state.lastStatus !== 'running') return task;
    if (isRunningLocally(projectID, task.id)) return task;

    const owner = task.state.runningOwner;
    if (owner?.instance) {
      const ownerStatus = await isOwnerAlive(owner, owners, { projectID, taskID: task.id });
      if (ownerStatus !== 'dead') return task;
    } else if (isFiniteNumber(task.state.lastRunAt) && nowMs - task.state.lastRunAt <= maxRunDurationMs) {
      return task;
    }

    const patch: ScheduledTaskStatePatch = {
      lastStatus: 'error',
      lastError: 'Scheduled task run was interrupted before completion',
      runningOwner: undefined,
      updatedAt: nowMs,
    };
    const matchesInterrupted = (candidate: ScheduledTask) => (
      candidate.state.lastStatus === 'running'
      && candidate.state.lastRunAt === task.state.lastRunAt
      && candidate.state.runningOwner?.pid === owner?.pid
      && candidate.state.runningOwner?.instance === owner?.instance
    );
    const hasConditionalWrite = Boolean(store.updateScheduledTaskStateIf);
    const result = hasConditionalWrite
      ? await store.updateScheduledTaskStateIf(projectID, task.id, matchesInterrupted, patch)
      : await store.updateScheduledTaskState(projectID, task.id, patch);

    const updated = hasConditionalWrite ? result.updated : Boolean(result.task);
    let reconciled = result.task ?? task;
    if (result.task) remember(projectID, result.task);
    if (updated && reconciled.schedule.kind === 'once' && reconciled.enabled) {
      const due = computeNextRunAt(reconciled, 0);
      if (
        due !== null
        && isFiniteNumber(reconciled.state.lastScheduledFor)
        && Math.abs(reconciled.state.lastScheduledFor - due) <= TASK_DUE_SLACK_MS
      ) {
        reconciled = await consumeOnce(projectID, reconciled);
      }
    }
    return reconciled;
  };

  return { readOwnOwner, isOwnerAlive, reconcile };
};

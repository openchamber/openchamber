import type { ScheduledTask } from '../projects/contracts.js';
import type { ScheduledTaskRunResult } from './runtime.js';
import type { MayStart } from './start-guard.js';
import { buildTaskKey } from './task-timers.js';

export interface RunNowDependencies {
  runningTaskKeys: ReadonlySet<string>;
  queuedTaskKeys: ReadonlySet<string>;
  runTask: (projectID: string, taskID: string, reason: 'manual', scheduledFor?: number, mayStart?: MayStart, armedTask?: ScheduledTask, restoreArchived?: boolean) => Promise<ScheduledTaskRunResult>;
}

export const createRunNow = ({ runningTaskKeys, queuedTaskKeys, runTask }: RunNowDependencies) => (
  async (projectID: string, taskID: string, mayStart?: MayStart, restoreArchived = false): Promise<ScheduledTaskRunResult> => {
    const taskKey = buildTaskKey(projectID, taskID);
    if (runningTaskKeys.has(taskKey)) return { ok: false, running: true, error: 'task is already running' };
    if (queuedTaskKeys.has(taskKey)) return { ok: false, queued: true, error: 'task is already queued' };
    return runTask(projectID, taskID, 'manual', undefined, mayStart, undefined, restoreArchived);
  }
);

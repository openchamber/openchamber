import type { ScheduledTask } from '../projects/contracts.js';
import type { ScheduledTaskRunResult } from './runtime.js';
import type { MayStart } from './start-guard.js';
export interface RunNowDependencies {
    runningTaskKeys: ReadonlySet<string>;
    queuedTaskKeys: ReadonlySet<string>;
    runTask: (projectID: string, taskID: string, reason: 'manual', scheduledFor?: number, mayStart?: MayStart, armedTask?: ScheduledTask, restoreArchived?: boolean) => Promise<ScheduledTaskRunResult>;
}
export declare const createRunNow: ({ runningTaskKeys, queuedTaskKeys, runTask }: RunNowDependencies) => (projectID: string, taskID: string, mayStart?: MayStart, restoreArchived?: boolean) => Promise<ScheduledTaskRunResult>;

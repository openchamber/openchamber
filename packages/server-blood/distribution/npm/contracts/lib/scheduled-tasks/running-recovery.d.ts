import type { ScheduledTask, ScheduledTaskStore } from '../projects/contracts.js';
import type { readProcessInstance as readProcessInstanceDefault } from './process-instance.js';
export interface RunningTaskRecoveryOptions {
    store: Pick<ScheduledTaskStore, 'updateScheduledTaskState' | 'updateScheduledTaskStateIf'>;
    readProcessInstance: typeof readProcessInstanceDefault;
    maxRunDurationMs: number;
    isRunningLocally: (projectID: string, taskID: string) => boolean;
    remember: (projectID: string, task: ScheduledTask) => void;
    logger: Pick<Console, 'warn'>;
}
export declare const createRunningTaskRecovery: ({ store, readProcessInstance, maxRunDurationMs, isRunningLocally, remember, logger, }: RunningTaskRecoveryOptions) => {
    readOwnOwner: () => Promise<{
        pid: number;
        instance: string;
    } | {
        instance?: undefined;
        pid: number;
    }>;
    claimManualStart: (projectID: string, task: ScheduledTask, runStartedAt: number, runningOwner: ScheduledTask['state']['runningOwner']) => Promise<boolean>;
    reconcile: (projectID: string, task: ScheduledTask, nowMs: number, owners: Map<number, Promise<string | null>>) => Promise<ScheduledTask>;
};

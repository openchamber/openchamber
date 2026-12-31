import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskStatePatch, ScheduledTaskStatus, ScheduledTaskStore } from '../projects/contracts.js';
import type { DueMs } from './folder-wait.js';
export declare const retryNote: (reason: string) => string;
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
    warn: (message: string, details: {
        projectID: string;
        taskID: string;
        error: string;
    }) => void;
}
export declare const createOnceDelivery: ({ store, dueMsOf, maxAttempts, delayMs, leaseMs, taskOf, arm, disarm, run, remember, cancelQueued, emitQueued, warn }: OnceDeliveryOptions) => {
    pendingFor: (task: ScheduledTask) => number | null;
    staleRetryPatch: (task: ScheduledTask) => ScheduledTaskStatePatch;
    consume: (projectID: string, task: ScheduledTask, reads?: number) => Promise<ScheduledTask>;
    resume: (projectID: string, task: ScheduledTask) => boolean;
    attempt: <Result extends AdmissionResult>(projectID: string, task: ScheduledTask, due: number, admit: (claimed: AdmissionClaim) => Promise<Result>, divertFailure: () => Promise<Result | null>) => Promise<Result>;
    settle: (projectID: string, status: ScheduledTaskStatus, task: ScheduledTask | null) => Promise<ScheduledTask | null>;
    cancel: (projectID: string, taskID: ScheduledTaskInput['id']) => Promise<void>;
};
export {};

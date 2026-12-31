import type { ScheduledTaskInput, ScheduledTaskState, ScheduledTaskStatePatch, ScheduledTaskStatus } from './contracts.js';
export declare const MAX_BRANCH_LENGTH = 200;
export declare const hasStateFields: (value: unknown) => value is ScheduledTaskStatePatch;
export declare const clampLength: (value: string, maxLength: number) => string;
export declare const normalizeState: (value: ScheduledTaskInput['state'], fallback: ScheduledTaskState | undefined) => ScheduledTaskState;
export declare const keepServerOwnedState: (state: ScheduledTaskState, stored: ScheduledTaskState | undefined, consumedOnce?: boolean) => {
    createdAt: number;
    lastStatus: ScheduledTaskStatus;
    lastRunAt?: number | undefined;
    lastDurationMs?: number | undefined;
    nextRunAt?: number | undefined;
    lastScheduledFor?: number | undefined;
    waitingForFolder?: number | undefined;
    sendRetry?: {
        due: number;
        attempts: number;
    } | undefined;
    lastCheckDigest?: string | undefined;
    runningOwner?: {
        pid: number;
        instance?: string | undefined;
    } | undefined;
    lastSessionId?: string | undefined;
    lastError?: string | undefined;
    lastRunIsolated?: boolean | undefined;
    lastRunBranch?: string | undefined;
    updatedAt: number;
};

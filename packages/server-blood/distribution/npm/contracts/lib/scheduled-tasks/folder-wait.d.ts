import type { ScheduledTask, ScheduledTaskStatePatch, ScheduledTaskStore } from '../projects/contracts.js';
export type DueMs = (task: ScheduledTask) => number | null;
export declare const createFolderWait: ({ store, dueMsOf, folderOf, isUnreachable, recheckMs }: {
    store: ScheduledTaskStore;
    dueMsOf: DueMs;
    folderOf: (projectID: string) => Promise<string | null>;
    isUnreachable?: ((directory: string) => Promise<boolean>) | undefined;
    recheckMs?: number | undefined;
}) => {
    pendingFor: (task: ScheduledTask) => number | null;
    offlineFolder: (projectID: string) => Promise<string | null>;
    wait: (projectID: string, task: ScheduledTask, due: number, { claimed }?: {
        claimed?: boolean | undefined;
    }) => Promise<import("../projects/contracts.js").ScheduledTaskStateResult>;
    staleWaitPatch: (task: ScheduledTask) => ScheduledTaskStatePatch;
    recheckMs: number;
};

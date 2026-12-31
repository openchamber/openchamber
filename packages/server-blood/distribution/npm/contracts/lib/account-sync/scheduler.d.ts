import type { DirtyHint, SyncAdapter } from './contracts.js';
import type { SyncStatusSnapshot } from './status.js';
export type ScheduleTimer = (callback: () => void, ms: number) => () => void;
export type SchedulerEngine = {
    syncNamespace(namespace: string, mode: 'full' | 'pull-only'): Promise<void>;
    status(): SyncStatusSnapshot;
};
export type SyncSchedulerOptions = {
    engine: SchedulerEngine;
    adapters: SyncAdapter[];
    isIdle: () => boolean;
    now?: () => number;
    schedule?: ScheduleTimer;
};
export declare const createSyncScheduler: (options: SyncSchedulerOptions) => {
    start(): void;
    stop(): void;
    markDirty(namespace: string, hint?: DirtyHint): void;
    requestPull(namespace?: string): void;
};

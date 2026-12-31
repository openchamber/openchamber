import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { type HistoryRange } from './history.js';
type EventHub = ReturnType<typeof createGlobalMessageStreamHub>;
export interface UsageHistoryOptions {
    dataDir: string;
    buildOpenCodeUrl: (route: string, query: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    chatRoots?: readonly string[];
    storageIdOf?: (projectId: string) => string;
    globalEventHub?: Pick<EventHub, 'subscribeEvent'> & Partial<Pick<EventHub, 'subscribeStatus'>>;
    now?: () => number;
    timeZone?: () => string;
    syncIntervalMs?: number;
    startDelayMs?: number;
    eventSyncDelayMs?: number;
    statsTimeoutMs?: number;
}
export interface UsageHistoryStatus {
    syncedAt: number | null;
    syncing: boolean;
    error: string | null;
}
export declare function createUsageHistoryRuntime({ dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, chatRoots, storageIdOf, globalEventHub, now, timeZone, syncIntervalMs, startDelayMs, eventSyncDelayMs, statsTimeoutMs, }: UsageHistoryOptions): {
    start(): void;
    stop(): Promise<void>;
    sync: () => Promise<void>;
    syncIfStale: () => Promise<void>;
    status: () => UsageHistoryStatus;
    read(range: HistoryRange): {
        timeZone: string;
        projects: import("./history.js").HistoryProject[];
        days: import("./history.js").HistoryDay[];
        syncedAt: number | null;
        syncing: boolean;
        error: string | null;
    };
};
export {};

import type { IndexerOptions } from './indexer.js';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { SearchOptions, SessionSearchOptions } from './contracts.js';
interface MessageSearchRuntimeOptions extends Pick<IndexerOptions, 'getArchivedSessions' | 'listRootSessions' | 'applyOwnedArchiveState' | 'logger'> {
    dataDir: string;
    buildOpenCodeUrl: (path: string, prefixOverride: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeEvent' | 'subscribeStatus'> & Partial<Pick<GlobalMessageStreamHub, 'isConnected'>>;
    readSettings: () => Promise<{
        enabled: boolean;
    }>;
}
export declare const createMessageSearchRuntime: ({ dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, globalEventHub, getArchivedSessions, listRootSessions, applyOwnedArchiveState, readSettings, logger, }: MessageSearchRuntimeOptions) => {
    supported: boolean;
    setEnabled: (next: boolean) => Promise<void>;
    deleteIndex: () => Promise<void>;
    search: ({ query, sessionId, directories, role, lifecycle, before, limit, order }: SearchOptions) => Promise<{
        status: 'query-too-short';
        hits: never[];
        next?: undefined;
        index?: undefined;
    } | {
        status: 'ok';
        hits: {
            id: import("node:sqlite").SQLOutputValue;
            sessionId: import("node:sqlite").SQLOutputValue;
            role: import("node:sqlite").SQLOutputValue;
            createdAt: import("node:sqlite").SQLOutputValue;
            sessionTitle: import("node:sqlite").SQLOutputValue;
            directory: import("node:sqlite").SQLOutputValue;
            archived: boolean;
            snippet: string;
            matchCount: number;
        }[];
        next: {
            createdAt: import("node:sqlite").SQLOutputValue;
            id: import("node:sqlite").SQLOutputValue;
        } | null;
        index: {
            sessions: string | number | bigint | NodeJS.NonSharedUint8Array;
            messages: string | number | bigint | NodeJS.NonSharedUint8Array;
            lifecycleComplete: boolean;
            backfill: {
                state: string;
                total: number;
                done: number;
                queued: number;
            };
        };
    } | null>;
    searchSessions: ({ query, directories, role, lifecycle, before, limit, exclude }: SessionSearchOptions) => Promise<{
        status: 'query-too-short';
        hits: never[];
        next?: undefined;
        totals?: undefined;
        index?: undefined;
    } | {
        status: 'ok';
        hits: {
            sessionId: import("node:sqlite").SQLOutputValue;
            sessionTitle: import("node:sqlite").SQLOutputValue;
            directory: import("node:sqlite").SQLOutputValue;
            archived: boolean;
            messageId: import("node:sqlite").SQLOutputValue;
            role: import("node:sqlite").SQLOutputValue;
            createdAt: import("node:sqlite").SQLOutputValue;
            snippet: string;
            matchCount: import("node:sqlite").SQLOutputValue;
        }[];
        next: {
            createdAt: import("node:sqlite").SQLOutputValue;
            sessionId: import("node:sqlite").SQLOutputValue;
        } | null;
        totals: import("./store.js").SessionSearchTotals | null;
        index: {
            sessions: string | number | bigint | NodeJS.NonSharedUint8Array;
            messages: string | number | bigint | NodeJS.NonSharedUint8Array;
            lifecycleComplete: boolean;
            backfill: {
                state: string;
                total: number;
                done: number;
                queued: number;
            };
        };
    } | null>;
    status: () => Promise<{
        state: string;
        sizeBytes: number;
        index: null;
    } | {
        state: string;
        sizeBytes: number;
        index: {
            sessions: string | number | bigint | NodeJS.NonSharedUint8Array;
            messages: string | number | bigint | NodeJS.NonSharedUint8Array;
            lifecycleComplete: boolean;
            backfill: {
                state: string;
                total: number;
                done: number;
                queued: number;
            };
        };
    }>;
    stop: () => Promise<void>;
};
export {};

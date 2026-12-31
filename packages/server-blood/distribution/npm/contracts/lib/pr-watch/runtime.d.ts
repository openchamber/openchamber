import { z } from 'zod';
import { parseTrackedItem } from '../tracked-items/items.js';
import type { createTrackedItemReaders } from '../tracked-items/readers.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import { type ReadProviderRemote } from './worktree.js';
import { PR_WATCH_SOURCE, type PrWatchEvent } from './wake-message.js';
export { PR_WATCH_SOURCE, type PrWatchEvent };
declare const snapshotSchema: z.ZodObject<{
    state: z.ZodEnum<{
        closed: "closed";
        merged: "merged";
        open: "open";
    }>;
    headSha: z.ZodNullable<z.ZodString>;
    checks: z.ZodNullable<z.ZodEnum<{
        failure: "failure";
        pending: "pending";
        success: "success";
        unknown: "unknown";
    }>>;
    merge: z.ZodNullable<z.ZodString>;
    activity: z.ZodNullable<z.ZodNumber>;
    title: z.ZodString;
}, z.core.$strip>;
declare const watchSchema: z.ZodObject<{
    sessionID: z.ZodString;
    directory: z.ZodString;
    url: z.ZodString;
    item: z.ZodUnknown;
    startedAt: z.ZodNumber;
    baselineAt: z.ZodCatch<z.ZodNumber>;
    last: z.ZodNullable<z.ZodObject<{
        state: z.ZodEnum<{
            closed: "closed";
            merged: "merged";
            open: "open";
        }>;
        headSha: z.ZodNullable<z.ZodString>;
        checks: z.ZodNullable<z.ZodEnum<{
            failure: "failure";
            pending: "pending";
            success: "success";
            unknown: "unknown";
        }>>;
        merge: z.ZodNullable<z.ZodString>;
        activity: z.ZodNullable<z.ZodNumber>;
        title: z.ZodString;
    }, z.core.$strip>>;
    queueRemoval: z.ZodCatch<z.ZodOptional<z.ZodObject<{
        cursor: z.ZodOptional<z.ZodNullable<z.ZodObject<{
            id: z.ZodString;
            createdAt: z.ZodISODateTime;
        }, z.core.$strip>>>;
        since: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>>;
    wake: z.ZodNullable<z.ZodObject<{
        events: z.ZodArray<z.ZodEnum<{
            activity: "activity";
            behind: "behind";
            "checks-failed": "checks-failed";
            "checks-passed": "checks-passed";
            closed: "closed";
            conflict: "conflict";
            merged: "merged";
            "queue-removed": "queue-removed";
            unreadable: "unreadable";
        }>>;
        messageID: z.ZodNullable<z.ZodString>;
        failedChecks: z.ZodCatch<z.ZodArray<z.ZodString>>;
        authors: z.ZodCatch<z.ZodArray<z.ZodString>>;
        queueRemovalReason: z.ZodCatch<z.ZodPipe<z.ZodOptional<z.ZodString>, z.ZodTransform<string | undefined, string | undefined>>>;
        notBefore: z.ZodCatch<z.ZodOptional<z.ZodNumber>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type PrWatchSnapshot = z.infer<typeof snapshotSchema>;
type Wake = NonNullable<z.infer<typeof watchSchema>['wake']>;
type ThreadItem = Extract<NonNullable<ReturnType<typeof parseTrackedItem>>, {
    number: number;
}>;
type Watch = Omit<z.infer<typeof watchSchema>, 'item'> & {
    item: ThreadItem;
};
type WakingWatch = Watch & {
    wake: Wake;
};
type Readers = Pick<ReturnType<typeof createTrackedItemReaders>, 'sourceControl'>;
export interface PrWatchEventHub {
    subscribeEvent: (listener: (event: {
        translated?: () => unknown[];
    } | null) => void) => () => void;
    subscribeStatus: (listener: (status: {
        type: string;
    } | null) => void) => () => void;
    isConnected?: () => boolean;
}
export interface PrWatchInput {
    sessionID: unknown;
    directory: string | null;
    url: unknown;
}
export interface TrackedWatchState {
    key: string;
    state: unknown;
    requestedAt?: number;
}
export interface PrWatchTrackedItems {
    setServerInterest: (owner: string, items: Map<string, ThreadItem>, options?: {
        queueRemovals?: boolean;
    }) => void;
    subscribe: (listener: (states: TrackedWatchState[]) => void) => () => void;
}
export interface PrWatchOptions {
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    broadcastUiEvent?: (event: {
        type: 'openchamber:pr-watch.updated';
        properties: {
            revision: number;
            sessionID: string;
            watches: PublicPrWatch[];
            watch: PublicPrWatch | null;
        };
    }) => void;
    dataDir: string;
    readSettings?: () => Promise<SettingsDocument | null>;
    readArchiveState?: (sessionID: string) => Promise<'active' | 'archived' | 'unknown'>;
    routeWake?: (sessionID: string, wake: ReturnType<typeof buildWakeMessage>, deliveryKey: string) => Promise<boolean>;
    insideSpace?: boolean;
    fetchImpl?: typeof fetch;
    now?: () => number;
    quietMs?: number;
    cleanupGraceMs?: number;
    retryDelayMs?: (failures: number) => number;
}
export interface PublicPrWatch {
    sessionID: string;
    directory: string;
    url: string;
    number: number;
    title: string;
    status: 'waking' | 'unknown' | 'pending' | 'passed' | 'failed' | 'open';
    startedAt: number;
}
export interface PublicPrWatchSnapshot {
    revision: number;
    watches: PublicPrWatch[];
}
export interface PublicPrWait {
    waitId: string;
    sessionID: string;
    directory: string;
    source: 'pr';
    extension: string;
    title: string;
    label: PublicPrWatch['status'];
    args: {
        url: string;
    };
    startedAt: number;
    status: 'waking' | 'waiting';
}
export interface PrWatchStartResult {
    watching: PublicPrWatch;
    next: string;
}
export interface PrWatchStopResult {
    watching: PublicPrWatch[];
    stopped: boolean;
}
export declare const parsePullRequestUrl: (value: PrWatchInput['url']) => import("../tracked-items/contracts.js").TrackedThread | null;
export declare const changesBetween: (previous: PrWatchSnapshot | null, next: PrWatchSnapshot | null) => PrWatchEvent[];
declare const buildWakeMessage: (watch: WakingWatch) => {
    text: string;
    description: string;
    metadata: {
        source: string;
        url: string;
        events: ("activity" | "behind" | "checks-failed" | "checks-passed" | "closed" | "conflict" | "merged" | "queue-removed" | "unreadable")[];
        failedChecks: string[];
        authors: string[];
        queueRemovalReason: string | undefined;
    };
};
export declare function createPrWatchRuntime({ buildOpenCodeUrl, getOpenCodeAuthHeaders, broadcastUiEvent, dataDir, readSettings, readArchiveState, routeWake, insideSpace, fetchImpl, now, quietMs, cleanupGraceMs, retryDelayMs, }: PrWatchOptions): {
    load: () => Promise<void>;
    snapshot: () => PublicPrWatchSnapshot;
    watch: ({ sessionID: rawSessionID, directory, url }: PrWatchInput) => Promise<PrWatchStartResult>;
    unwatch: (rawSessionID: PrWatchInput['sessionID'], url?: PrWatchInput['url']) => Promise<PrWatchStopResult>;
    waitSource: () => {
        source: string;
        extension: string;
        title: string;
        description: string;
        params: {
            url: {
                type: string;
                description: string;
                required: boolean;
            };
        };
    } | null;
    listWaits: (sessionID: string) => Promise<PublicPrWait[]>;
    attach: ({ trackedItems: service, readers: itemReaders, readProviderRemote: remoteReader }: {
        trackedItems: PrWatchTrackedItems;
        readers: Readers;
        readProviderRemote?: ReadProviderRemote | undefined;
    }) => void;
    processPayload: (payload: TrackedWatchState['state']) => void;
    start: (globalEventHub?: PrWatchEventHub | null) => () => void;
    stop: () => void;
    flush: () => Promise<void>;
};

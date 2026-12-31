import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import { type UsageReadDependencies } from '../openchamber-control/usage-read.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { createWatchRuntime } from './runtime.js';
type Options = Pick<Parameters<typeof createWatchRuntime>[0], 'dataDir' | 'archiveState' | 'recordReport' | 'lead' | 'readWork'> & {
    readSettings: UsageReadDependencies['readSettings'];
    client: () => SessionClient;
    broadcast: (event: {
        type: 'openchamber:watch-changed';
        properties: {
            sessionId: string;
        };
    }) => void;
};
export declare const createWatchServer: ({ readSettings, client, broadcast, ...options }: Options) => {
    subscriptions: (owner: string) => ({
        mode: "quota";
        minutes: number;
        providerId: string;
        window: string;
        remainingPercent?: number | undefined;
        reset?: boolean | undefined;
        watchId: string;
        nextDueAt: number | null;
        unavailable: boolean;
        sample: {
            at: number;
            remaining: number | null;
            resetAt: number | null;
        } | null;
    } | {
        childIds?: string[] | undefined;
        mode: "immediate";
        watchId: string;
        nextDueAt: number | null;
        unavailable: boolean;
        sample: {
            at: number;
            remaining: number | null;
            resetAt: number | null;
        } | null;
    } | {
        childIds?: string[] | undefined;
        mode: "batch";
        minutes: number;
        watchId: string;
        nextDueAt: number | null;
        unavailable: boolean;
        sample: {
            at: number;
            remaining: number | null;
            resetAt: number | null;
        } | null;
    } | {
        childIds?: string[] | undefined;
        minutes: number;
        mode: 'batch';
        watchId: string;
        nextDueAt: number | null;
        unavailable: boolean;
        sample: {
            at: number;
            remaining: number | null;
            resetAt: number | null;
        } | null;
    })[];
    reports: import("./contracts.js").WatchReports;
    started: (owner: string, assignments?: {
        item: string;
        choice: import("./contracts.js").WakeChoice | false;
    }[], after?: number) => (() => void) | undefined;
    workChanged: (owner: string, running: boolean, ownResult?: boolean) => void;
    cursor: (owner: string) => number;
    validateGroup: (owner: string, choices: import("./contracts.js").WakeChoice[]) => void;
    execute: (owner: string, action: string, input: import("../openchamber-control/contracts.js").ControlInput & {
        action?: string;
    }) => Promise<{
        stopped: string[];
    } | {
        mode: "quota";
        minutes: number;
        providerId: string;
        window: string;
        remainingPercent?: number | undefined;
        reset?: boolean | undefined;
        stopped?: undefined;
        watchId: string;
        nextDueAt: number | null;
    } | {
        childIds?: string[] | undefined;
        mode: "immediate";
        stopped?: undefined;
        watchId: string;
        nextDueAt: number | null;
    } | {
        childIds?: string[] | undefined;
        mode: "batch";
        minutes: number;
        stopped?: undefined;
        watchId: string;
        nextDueAt: number | null;
    } | {
        subscriptions: ({
            mode: "quota";
            minutes: number;
            providerId: string;
            window: string;
            remainingPercent?: number | undefined;
            reset?: boolean | undefined;
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            mode: "immediate";
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            mode: "batch";
            minutes: number;
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            minutes: number;
            mode: 'batch';
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        })[];
        events: ({
            id: string;
            at: number;
            watchId: string;
            source: "overview" | "quota" | "session" | "squad";
            sessionId?: string | undefined;
            title?: string | undefined;
            machine?: string | undefined;
            machineId?: string | undefined;
            state: string;
            text: string;
        } & {
            batchId?: string;
        })[];
        cursor: string | null;
        hasMore: boolean;
    } | {
        subscriptions: ({
            mode: "quota";
            minutes: number;
            providerId: string;
            window: string;
            remainingPercent?: number | undefined;
            reset?: boolean | undefined;
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            mode: "immediate";
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            mode: "batch";
            minutes: number;
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            minutes: number;
            mode: 'batch';
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        })[];
    }>;
    registerRoutes: (app: import("../shared/http-contracts.js").Application) => void;
    read: (owner: string, input: import("./contracts.js").WatchQuery, descending?: boolean) => {
        subscriptions: ({
            mode: "quota";
            minutes: number;
            providerId: string;
            window: string;
            remainingPercent?: number | undefined;
            reset?: boolean | undefined;
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            mode: "immediate";
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            mode: "batch";
            minutes: number;
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        } | {
            childIds?: string[] | undefined;
            minutes: number;
            mode: 'batch';
            watchId: string;
            nextDueAt: number | null;
            unavailable: boolean;
            sample: {
                at: number;
                remaining: number | null;
                resetAt: number | null;
            } | null;
        })[];
        events: ({
            id: string;
            at: number;
            watchId: string;
            source: "overview" | "quota" | "session" | "squad";
            sessionId?: string | undefined;
            title?: string | undefined;
            machine?: string | undefined;
            machineId?: string | undefined;
            state: string;
            text: string;
        } & {
            batchId?: string;
        })[];
        cursor: string | null;
        hasMore: boolean;
    };
    readQuota: (owner: string, afterSeq: number) => {
        seq: number;
        id: string;
        at: number;
        watchId: string;
        state: string;
        text: string;
    }[];
    reconcile: (owner?: string) => Promise<void>;
    stop: () => void;
    remove: (owner: string, deleted: boolean) => void;
    wakes: {
        read: (owner: string) => Pick<ReturnType<ReturnType<typeof import('./attention.js').createAttention>['read']>, 'requests' | 'revision'>;
        change: (owner: string, item: string, choice: import("./contracts.js").WakeChoice | false, revision: string) => void;
    };
    idle: (owner: string) => void;
    processPayload: (event: TranslatedEvent) => void;
};
export {};

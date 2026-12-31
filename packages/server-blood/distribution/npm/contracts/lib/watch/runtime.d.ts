import type { Application } from '../shared/http-contracts.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { type DispatchResultMessage } from '../dispatch-results/message.js';
import { type Batch, type WatchQuery, type WatchReports } from './contracts.js';
import type { WorkSnapshot } from './attention.js';
import type { WakeChoice } from './contracts.js';
import { type ProviderReading } from './quota.js';
interface Options {
    asleep?: (owner: string, stoppedAt: number) => Promise<boolean>;
    onDeferred?: (owner: string) => void;
    readWork?: (owner: string, requested: string[]) => Promise<WorkSnapshot | null>;
    dataDir: string;
    now?: () => number;
    archiveState: (owner: string) => Promise<'active' | 'archived' | 'unknown'>;
    send: (batch: Batch) => Promise<void>;
    readUsage: (providerId: string) => Promise<ProviderReading>;
    lead: {
        known: (owner: string) => boolean;
        check: (owner: string) => Promise<boolean>;
    };
    recordReport: (owner: string, id: string, message: DispatchResultMessage) => void | Promise<void>;
}
export declare const createWatchRuntime: ({ dataDir, now, archiveState, send, readUsage, recordReport, onDeferred, lead, readWork, asleep }: Options) => {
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
    reports: WatchReports;
    started: (owner: string, assignments?: {
        item: string;
        choice: WakeChoice | false;
    }[], after?: number) => (() => void) | undefined;
    workChanged: (owner: string, running: boolean, ownResult?: boolean) => void;
    cursor: (owner: string) => number;
    validateGroup: (owner: string, choices: WakeChoice[]) => void;
    execute: (owner: string, action: string, input: ControlInput & {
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
    registerRoutes: (app: Application) => void;
    read: (owner: string, input: WatchQuery, descending?: boolean) => {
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
        change: (owner: string, item: string, choice: WakeChoice | false, revision: string) => void;
    };
    idle: (owner: string) => void;
};
export {};

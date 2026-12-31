import { z } from 'zod';
import { type DispatchResultMessage } from '../dispatch-results/message.js';
import type { Batch, Config, SquadNote, WatchQuery } from './contracts.js';
import { type Sample } from './quota.js';
declare const subscriptionSchema: z.ZodObject<{
    owner: z.ZodString;
    watchId: z.ZodString;
    revision: z.ZodString;
    config: z.ZodUnion<readonly [z.ZodDiscriminatedUnion<[z.ZodObject<{
        childIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
        mode: z.ZodLiteral<"immediate">;
    }, z.core.$strict>, z.ZodObject<{
        childIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
        mode: z.ZodLiteral<"batch">;
        minutes: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        mode: z.ZodLiteral<"quota">;
        minutes: z.ZodDefault<z.ZodNumber>;
        providerId: z.ZodString;
        window: z.ZodString;
        remainingPercent: z.ZodOptional<z.ZodNumber>;
        reset: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>], "mode">, z.ZodPipe<z.ZodObject<{
        childIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
        mode: z.ZodEnum<{
            intervention: "intervention";
            overview: "overview";
        }>;
        minutes: z.ZodDefault<z.ZodNumber>;
    }, z.core.$strip>, z.ZodTransform<{
        childIds?: string[] | undefined;
        minutes: number;
        mode: 'batch';
    }, {
        childIds?: string[] | undefined;
        mode: "intervention" | "overview";
        minutes: number;
    }>>]>;
    due: z.ZodNullable<z.ZodNumber>;
    sample: z.ZodNullable<z.ZodObject<{
        at: z.ZodNumber;
        remaining: z.ZodNullable<z.ZodNumber>;
        resetAt: z.ZodNullable<z.ZodNumber>;
    }, z.core.$strip>>;
    unavailable: z.ZodBoolean;
    failures: z.ZodDefault<z.ZodNumber>;
}, z.core.$strip>;
export type Subscription = z.infer<typeof subscriptionSchema>;
export declare const openWatchStore: (directory: string, now: () => number) => {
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
    replace: (owner: string, watchId: string | undefined, config?: Config, sample?: Sample | null) => {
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
    };
    advance: (sub: Subscription, due: number | null, notice?: string, sample?: Sample | null) => void;
    accept: (owner: string, id: string, message: DispatchResultMessage, wake: boolean, lead: boolean) => "deferred" | "deliver" | "replay";
    acceptNote: (owner: string, { id, squad, kind, text, key, silence, pending }: SquadNote) => boolean;
    attention: {
        started: (owner: string, assignments?: {
            item: string;
            choice: import("./contracts.js").WakeChoice | false;
        }[], after?: number) => void | (() => void);
        ownResult: (owner: string) => void;
        reported: (owner: string, result: import("./attention.js").Completion) => void;
        settle: (owner: string, revision: string, snapshot: import("./attention.js").WorkSnapshot, checkedAt: number) => void;
        read: (owner: string) => {
            revision: string;
            armed: boolean;
            covered: boolean;
            last: string;
            requests: {
                item: string;
                choice: {
                    note?: string | undefined;
                    group?: string | undefined;
                    total?: number | undefined;
                };
                done: boolean;
                muted?: boolean | undefined;
                token?: string | undefined;
            }[];
        };
        remove: (owner: string) => void;
        cursor: (owner: string) => number;
        discardStop: (owner: string) => void;
        owners: () => string[];
        replaceChild: (owner: string, previous: string, next: string) => void;
        change: (owner: string, item: string, choice: import("./contracts.js").WakeChoice | false, revision: string) => boolean;
    };
    retireBatches: (owner: string) => void;
    due: () => {
        owner: string;
        watchId: string;
        revision: string;
        config: {
            mode: "quota";
            minutes: number;
            providerId: string;
            window: string;
            remainingPercent?: number | undefined;
            reset?: boolean | undefined;
        } | {
            childIds?: string[] | undefined;
            mode: "immediate";
        } | {
            childIds?: string[] | undefined;
            mode: "batch";
            minutes: number;
        } | {
            childIds?: string[] | undefined;
            minutes: number;
            mode: 'batch';
        };
        due: number | null;
        sample: {
            at: number;
            remaining: number | null;
            resetAt: number | null;
        } | null;
        unavailable: boolean;
        failures: number;
    }[];
    forget: (owner: string) => void;
    archive: (owner: string) => void;
    rotateDeliveryId: (previousId: string, nextId: string) => {
        silence?: import('./contracts.js').Batch['silence'];
        parts?: import('./contracts.js').Batch['parts'];
        sealed?: boolean | undefined;
        stoppedAt?: number | undefined;
        sessionID: string;
        id: string;
        text: string;
        description: string;
        early?: true | undefined;
        metadata: {
            source: "openchamber-watch";
            watchId: string;
            batchId: string;
            count: number;
            kind: "alarm" | "batch" | "overview" | "quota";
        };
    } | null;
    seal: (batches: Batch[]) => Batch | undefined;
    openQuestions: (batch: Batch) => Batch | undefined;
    stillSilent: ({ poolId, at }: NonNullable<Batch['silence']>) => boolean;
    completed: (owner: string, child: string, machine?: string) => boolean;
    ownersWithOldWatches: () => string[];
    hasDelivery: (id: string) => boolean;
    matches: (owner: string, child: string) => boolean;
    pendingChildren: (owner: string) => string[];
    deliveries: () => {
        silence?: import('./contracts.js').Batch['silence'];
        parts?: import('./contracts.js').Batch['parts'];
        sealed?: boolean | undefined;
        stoppedAt?: number | undefined;
        sessionID: string;
        id: string;
        text: string;
        description: string;
        early?: true | undefined;
        metadata: {
            source: "openchamber-watch";
            watchId: string;
            batchId: string;
            count: number;
            kind: "alarm" | "batch" | "overview" | "quota";
        };
    }[];
    ack: (id: string) => void;
    next: () => number | null;
    close: () => void;
};
export {};

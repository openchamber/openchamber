import { z } from 'zod';
import type { DispatchResultMessage } from '../dispatch-results/message.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { Query } from '../shared/http-contracts.js';
export declare const LEAD_WATCH = "lead-default";
export declare const wakeChoice: z.ZodPipe<z.ZodUnion<readonly [z.ZodPipe<z.ZodLiteral<true>, z.ZodTransform<{}, true>>, z.ZodObject<{
    note: z.ZodOptional<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    note: z.ZodOptional<z.ZodString>;
    group: z.ZodString;
    total: z.ZodNumber;
}, z.core.$strict>]>, z.ZodObject<{
    note: z.ZodOptional<z.ZodString>;
    group: z.ZodOptional<z.ZodString>;
    total: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>>;
export type WakeChoice = z.output<typeof wakeChoice>;
export declare const storedChoice: z.ZodPipe<z.ZodUnion<[typeof wakeChoice, z.ZodObject<{
    note: z.ZodOptional<z.ZodString>;
    group: z.ZodString;
    total: z.ZodNumber;
}, z.core.$strict>]>, typeof wakeChoice.out>;
declare const config: z.ZodDiscriminatedUnion<[z.ZodObject<{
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
}, z.core.$strict>], "mode">;
export declare const configSchema: z.ZodPreprocess<z.ZodDiscriminatedUnion<[z.ZodObject<{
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
}, z.core.$strict>], "mode">, unknown>;
export declare const storedConfigSchema: z.ZodUnion<readonly [z.ZodDiscriminatedUnion<[z.ZodObject<{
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
export declare const selector: z.ZodObject<{
    watchId: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const page: z.ZodObject<{
    watchId: z.ZodOptional<z.ZodString>;
    cursor: z.ZodOptional<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<number, string>>, z.ZodNumber>>;
    limit: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
}, z.core.$strip>;
export type WatchQuery = Query | Pick<ControlInput, 'watchId' | 'cursor' | 'limit'>;
export declare const parseInput: <T>(result: z.ZodSafeParseResult<T>) => T;
export type Config = z.infer<typeof config>;
export type QuotaConfig = Extract<Config, {
    mode: 'quota';
}>;
export interface SquadNote {
    id: string;
    squad: string;
    kind: 'result' | 'stall' | 'question' | 'failed' | 'missing';
    text: string;
    key?: string | undefined;
    silence?: { poolId: string; at: number };
    pending?: { poolId: string; key: string; attempt: number; question: string };
}
export type WatchReports = {
    replaceChild?: (owner: string, previous: string, next: string) => void;
    accept: (owner: string, id: string, message: DispatchResultMessage, wake: boolean) => Promise<boolean>;
    matches: (owner: string, child: string) => boolean;
    pendingChildren: (owner: string) => string[];
    acceptNote: (owner: string, note: SquadNote) => Promise<boolean>;
    check: (owner: string) => void;
    isLead: (owner: string) => Promise<boolean>;
    completed: (owner: string, child: string, machine?: string) => boolean;
    observeSessions: (read: (owner: string) => Promise<boolean | null>) => void;
};
export declare const eventSchema: z.ZodObject<{
    id: z.ZodString;
    at: z.ZodNumber;
    watchId: z.ZodString;
    source: z.ZodEnum<{
        overview: "overview";
        quota: "quota";
        session: "session";
        squad: "squad";
    }>;
    sessionId: z.ZodOptional<z.ZodString>;
    title: z.ZodOptional<z.ZodString>;
    machine: z.ZodOptional<z.ZodString>;
    machineId: z.ZodOptional<z.ZodString>;
    state: z.ZodString;
    text: z.ZodString;
}, z.core.$strip>;
export type WatchEvent = z.infer<typeof eventSchema>;
export declare const batchSchema: z.ZodObject<{
    silence: z.ZodOptional<z.ZodObject<{ poolId: z.ZodString; at: z.ZodNumber }>>;
    parts: z.ZodOptional<z.ZodArray<z.ZodObject<{
        text: z.ZodString;
        pending: z.ZodOptional<z.ZodObject<{ poolId: z.ZodString; key: z.ZodString; attempt: z.ZodNumber; question: z.ZodString }>>;
    }>>>;
    sealed: z.ZodOptional<z.ZodBoolean>;
    stoppedAt: z.ZodOptional<z.ZodNumber>;
    sessionID: z.ZodString;
    id: z.ZodString;
    text: z.ZodString;
    description: z.ZodString;
    early: z.ZodOptional<z.ZodLiteral<true>>;
    metadata: z.ZodObject<{
        source: z.ZodLiteral<"openchamber-watch">;
        watchId: z.ZodString;
        batchId: z.ZodString;
        count: z.ZodNumber;
        kind: z.ZodEnum<{
            alarm: "alarm";
            batch: "batch";
            overview: "overview";
            quota: "quota";
        }>;
    }, z.core.$strip>;
}, z.core.$strip>;
export type Batch = z.infer<typeof batchSchema>;
export {};

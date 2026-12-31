import { z } from 'zod';
export interface SessionDropCodes {
    malformed: string;
    outsideRoot: string;
    hostId: string;
    claimed: string;
    eventHostSession: string;
    eventOutsideRoot: string;
}
declare const eventSchema: z.ZodObject<{
    type: z.ZodString;
    data: z.ZodOptional<z.ZodObject<{
        sessionID: z.ZodOptional<z.ZodString>;
        location: z.ZodOptional<z.ZodObject<{
            directory: z.ZodUnknown;
        }, z.core.$loose>>;
        info: z.ZodCatch<z.ZodOptional<z.ZodNullable<z.ZodObject<{
            sessionID: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            metadata: z.ZodCatch<z.ZodOptional<z.ZodNullable<z.ZodObject<{
                sessionID: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$loose>>>>;
        }, z.core.$loose>>>>;
        form: z.ZodCatch<z.ZodOptional<z.ZodNullable<z.ZodObject<{
            sessionID: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$loose>>>>;
    }, z.core.$loose>>;
    location: z.ZodOptional<z.ZodObject<{
        directory: z.ZodUnknown;
    }, z.core.$loose>>;
}, z.core.$loose>;
export declare const requiredSessionFields: <Value>(value: Value, key: 'id' | 'data' | 'sessionID') => Value & {
    id?: unknown;
    data?: unknown;
    type?: unknown;
    sessionID?: unknown;
};
type EventData = NonNullable<z.infer<typeof eventSchema>['data']>;
export declare const namedSessionIds: (data: EventData | undefined) => string[];
export declare const eventDirectories: <Payload>(payload: Payload) => {}[] | null;
export interface UpstreamOwnership {
    key: string;
    ownsDirectory: (directory: string, key: string) => boolean;
    isHostSessionId: (id: string) => boolean;
    codes: SessionDropCodes;
}
export declare function filterUpstreamSessionRecords<Record>({ key, records, ownsDirectory, isHostSessionId, claimedBy, codes, adapt }: UpstreamOwnership & {
    records: Record[];
    claimedBy: (id: string) => string | null;
    adapt?: ((record: Record) => Record) | undefined;
}): {
    records: unknown[];
    dropped: {
        [code: string]: number;
    };
};
export declare function upstreamEventDropCode<Payload>({ key, payload, ownsDirectory, isHostSessionId, codes }: UpstreamOwnership & {
    payload: Payload;
}): string | null;
export interface MergedSessionList {
    data: unknown[];
    spaces?: unknown[];
    nodes?: unknown[];
}
export interface UpstreamSessionList {
    key: string;
    records: unknown[];
    state: 'unknown' | 'complete' | 'partial' | 'stale';
    conflicts: number;
}
export interface UpstreamSessionIndexOptions {
    logTag: string;
    describe: (key: string) => string;
    ownsDirectory: (directory: string, key: string) => boolean;
    codes: SessionDropCodes;
    keepClaimsUntilForgotten?: boolean;
    keepClaimsOnPartialList?: boolean;
    onClaimsChange?: (change: 'added' | 'released') => void;
    onDeleted?: ((key: string, sessionId: string) => void) | null;
    quietDrop?: <Payload>(code: string, payload: Payload) => boolean;
    logger?: {
        warn?: (message: string) => void;
    };
}
export declare function createUpstreamSessionIndex({ logTag, describe, ownsDirectory, codes, keepClaimsUntilForgotten, keepClaimsOnPartialList, onClaimsChange, onDeleted, quietDrop, logger }: UpstreamSessionIndexOptions): {
    isHostSessionId: <Id>(id: Id) => boolean;
    claimedBy: <Id>(id: Id) => string | null;
    observeHostId: <Id>(id: Id) => void;
    observeHostRecords<Record>(records: Record[]): void;
    observeHostEvent<Payload>(payload: Payload): void;
    acceptList<Record>(key: string, records: Record[], { complete, adapt }: {
        complete: boolean;
        adapt?: (record: Record) => Record;
    }): UpstreamSessionList;
    markUnreachable(key: string): UpstreamSessionList;
    invalidateRecord(key: string, sessionId: string): void;
    forget(key: string): void;
    acceptEvent<Payload>(key: string, payload: Payload): boolean;
    sessionDropCode<Id, Directory = null>(key: string, sessionId: Id, directory?: Directory | null): string | null;
    claimEntries: () => [string, string][];
    restoreClaims(entries: Array<[string, string]>): void;
    claimKeys(): Set<string>;
    claimedIdsOf(key: string): string[];
    release: (key: string, sessionId: string) => void;
    snapshot(): {
        key: string;
        state: "complete" | "partial" | "stale" | "unknown";
        records: unknown[];
        conflicts: number;
    }[];
};
export type UpstreamSessionIndex = ReturnType<typeof createUpstreamSessionIndex>;
export {};

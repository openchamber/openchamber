import { z } from 'zod';
declare const itemStatusSchema: z.ZodEnum<{
    conflict: "conflict";
    deferred: "deferred";
    dirty: "dirty";
    "needs-update": "needs-update";
    orphaned: "orphaned";
    skipped: "skipped";
    synced: "synced";
}>;
export type ItemStatus = z.infer<typeof itemStatusSchema>;
declare const remoteSchema: z.ZodObject<{
    version: z.ZodNumber;
    q: z.ZodNumber;
    digest: z.ZodString;
    deleted: z.ZodBoolean;
    t: z.ZodNumber;
    device: z.ZodString;
    generation: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export type RemoteRecord = z.infer<typeof remoteSchema>;
declare const itemStateSchema: z.ZodObject<{
    oid: z.ZodString;
    scope: z.ZodString;
    remote: z.ZodNullable<z.ZodObject<{
        version: z.ZodNumber;
        q: z.ZodNumber;
        digest: z.ZodString;
        deleted: z.ZodBoolean;
        t: z.ZodNumber;
        device: z.ZodString;
        generation: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    pendingRemote: z.ZodNullable<z.ZodObject<{
        version: z.ZodNumber;
        q: z.ZodNumber;
        digest: z.ZodString;
        deleted: z.ZodBoolean;
        t: z.ZodNumber;
        device: z.ZodString;
        generation: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    baseHash: z.ZodNullable<z.ZodString>;
    localHash: z.ZodNullable<z.ZodString>;
    fingerprint: z.ZodNullable<z.ZodString>;
    revision: z.ZodNullable<z.ZodString>;
    status: z.ZodEnum<{
        conflict: "conflict";
        deferred: "deferred";
        dirty: "dirty";
        "needs-update": "needs-update";
        orphaned: "orphaned";
        skipped: "skipped";
        synced: "synced";
    }>;
    reason: z.ZodNullable<z.ZodString>;
    conflictLocalHash: z.ZodNullable<z.ZodString>;
    localT: z.ZodNumber;
}, z.core.$strip>;
export type ItemState = z.infer<typeof itemStateSchema>;
declare const rejectedSchema: z.ZodObject<{
    oid: z.ZodString;
    reason: z.ZodString;
    at: z.ZodNumber;
}, z.core.$strip>;
export type RejectedObject = z.infer<typeof rejectedSchema>;
declare const storedNamespaceSchema: z.ZodObject<{
    schemaVersion: z.ZodLiteral<1>;
    cursor: z.ZodNumber;
    cutover: z.ZodNullable<z.ZodObject<{
        generation: z.ZodNumber;
        objects: z.ZodRecord<z.ZodString, z.ZodTuple<[z.ZodNumber, z.ZodString], null>>;
    }, z.core.$strip>>;
    retired: z.ZodBoolean;
    confirmedDeletes: z.ZodNullable<z.ZodString>;
    pausedDeletes: z.ZodOptional<z.ZodArray<z.ZodString>>;
    items: z.ZodArray<z.ZodTuple<[z.ZodString, z.ZodObject<{
        oid: z.ZodString;
        scope: z.ZodString;
        remote: z.ZodNullable<z.ZodObject<{
            version: z.ZodNumber;
            q: z.ZodNumber;
            digest: z.ZodString;
            deleted: z.ZodBoolean;
            t: z.ZodNumber;
            device: z.ZodString;
            generation: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        pendingRemote: z.ZodNullable<z.ZodObject<{
            version: z.ZodNumber;
            q: z.ZodNumber;
            digest: z.ZodString;
            deleted: z.ZodBoolean;
            t: z.ZodNumber;
            device: z.ZodString;
            generation: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        baseHash: z.ZodNullable<z.ZodString>;
        localHash: z.ZodNullable<z.ZodString>;
        fingerprint: z.ZodNullable<z.ZodString>;
        revision: z.ZodNullable<z.ZodString>;
        status: z.ZodEnum<{
            conflict: "conflict";
            deferred: "deferred";
            dirty: "dirty";
            "needs-update": "needs-update";
            orphaned: "orphaned";
            skipped: "skipped";
            synced: "synced";
        }>;
        reason: z.ZodNullable<z.ZodString>;
        conflictLocalHash: z.ZodNullable<z.ZodString>;
        localT: z.ZodNumber;
    }, z.core.$strip>], null>>;
    rejected: z.ZodArray<z.ZodObject<{
        oid: z.ZodString;
        reason: z.ZodString;
        at: z.ZodNumber;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type NamespaceState = Omit<z.infer<typeof storedNamespaceSchema>, 'items'> & {
    items: Record<string, ItemState>;
};
declare const engineStateSchema: z.ZodObject<{
    deviceId: z.ZodString;
    incarnation: z.ZodString;
    hashKey: z.ZodString;
    firstSync: z.ZodRecord<z.ZodString, z.ZodObject<{
        choice: z.ZodEnum<{
            account: "account";
            local: "local";
        }>;
        at: z.ZodNumber;
    }, z.core.$strip>>;
    paused: z.ZodBoolean;
}, z.core.$strip>;
export type EngineState = z.infer<typeof engineStateSchema>;
declare const journalSchema: z.ZodObject<{
    round: z.ZodString;
    phase: z.ZodEnum<{
        apply: "apply";
        commit: "commit";
    }>;
    keys: z.ZodArray<z.ZodString>;
    startedAt: z.ZodNumber;
    imports: z.ZodOptional<z.ZodArray<z.ZodTuple<[z.ZodString, z.ZodString], null>>>;
}, z.core.$strip>;
export type Journal = z.infer<typeof journalSchema>;
export declare const keyedRecord: <Value>(entries?: Iterable<[string, Value]>) => Record<string, Value>;
export declare const emptyNamespaceState: () => NamespaceState;
export declare const writeFileDurable: (target: string, content: Uint8Array | string) => Promise<void>;
export type SyncStateStore = ReturnType<typeof createSyncStateStore>;
export declare const createSyncStateStore: (dataDir: string, keyspace: string) => {
    root: string;
    readEngine(): Promise<EngineState | null>;
    writeEngine: (state: EngineState) => Promise<void>;
    newHashKey: () => string;
    readNamespace(namespace: string): Promise<NamespaceState | null>;
    writeNamespace: (namespace: string, state: NamespaceState) => Promise<void>;
    readBase: (namespace: string, oid: string, hash: string) => Promise<Buffer<ArrayBufferLike> | null>;
    writeBase: (namespace: string, oid: string, hash: string, bytes: Uint8Array) => Promise<void>;
    pruneBases(namespace: string, touched: Set<string>, keep: Map<string, string | null>): Promise<void>;
    readPending: (namespace: string, oid: string) => Promise<Buffer<ArrayBufferLike> | null>;
    writePending: (namespace: string, oid: string, bytes: Uint8Array) => Promise<void>;
    removePending: (namespace: string, oid: string) => Promise<void>;
    readJournal(namespace: string): Promise<Journal | null>;
    writeJournal: (namespace: string, journal: Journal) => Promise<void>;
    clearJournal: (namespace: string) => Promise<void>;
    backupDir: (at: number) => string;
};
export {};

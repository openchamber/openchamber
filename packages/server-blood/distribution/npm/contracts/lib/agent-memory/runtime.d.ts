export declare const MEMORY_TITLE_MAX_LENGTH = 60;
export declare const MEMORY_BODY_MAX_LENGTH = 2000;
import { z } from 'zod';
import type { MemoryDocument, MemoryEntry, MemoryScope, MemoryTarget, MemoryWriteInput } from './contracts.js';
interface MemoryRuntimeDependencies {
    fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'mkdir' | 'writeFile' | 'rename' | 'rm' | 'realpath' | 'lstat' | 'readlink' | 'chmod' | 'stat'>;
    path: Pick<typeof import('node:path'), 'join' | 'dirname'>;
    projectsDirPath: string;
    userConfigRoot: string;
    createId?: () => string;
    storageIdOf?: (projectId: string) => string;
}
interface ResolvedMemoryTarget {
    scope: MemoryScope;
    key: string;
    filePath: string;
}
declare const dreamRecordSchema: z.ZodObject<{
    finishedAt: z.ZodNumber;
    status: z.ZodCatch<z.ZodEnum<{
        done: "done";
        failed: "failed";
    }>>;
    merged: z.ZodCatch<z.ZodNumber>;
    removed: z.ZodCatch<z.ZodNumber>;
    rewritten: z.ZodCatch<z.ZodNumber>;
    undone: z.ZodCatch<z.ZodBoolean>;
    error: z.ZodCatch<z.ZodNullable<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>>;
    toDocs: z.ZodCatch<z.ZodArray<z.ZodString>>;
}, z.core.$strip>;
declare const dreamStateSchema: z.ZodObject<{
    memoryFile: z.ZodOptional<z.ZodString>;
    lastRunAt: z.ZodCatch<z.ZodNullable<z.ZodNumber>>;
    record: z.ZodCatch<z.ZodNullable<z.ZodObject<{
        finishedAt: z.ZodNumber;
        status: z.ZodCatch<z.ZodEnum<{
            done: "done";
            failed: "failed";
        }>>;
        merged: z.ZodCatch<z.ZodNumber>;
        removed: z.ZodCatch<z.ZodNumber>;
        rewritten: z.ZodCatch<z.ZodNumber>;
        undone: z.ZodCatch<z.ZodBoolean>;
        error: z.ZodCatch<z.ZodNullable<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>>;
        toDocs: z.ZodCatch<z.ZodArray<z.ZodString>>;
    }, z.core.$strip>>>;
    snapshot: z.ZodCatch<z.ZodNullable<z.ZodArray<z.ZodUnknown>>>;
    after: z.ZodCatch<z.ZodNullable<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        updatedAt: z.ZodNumber;
    }, z.core.$strip>>>>;
}, z.core.$strip>;
export type DreamRecord = z.infer<typeof dreamRecordSchema>;
export type DreamState = Omit<z.infer<typeof dreamStateSchema>, 'snapshot'> & {
    snapshot: MemoryEntry[] | null;
};
interface DreamWriteInput {
    lastRunAt: number | null;
    record: unknown;
    snapshot: unknown;
    after?: unknown;
}
interface StoredDreamState {
    lastRunAt: number | null;
    record: DreamRecord | null;
    snapshot: unknown[] | null;
    after: unknown[] | null;
}
interface DreamBinding {
    memoryFile: string;
    stateFile: string;
    stateTarget: string;
}
interface DreamMutation {
    before: MemoryEntry;
    after: MemoryEntry | null;
}
interface DreamPassStore {
    target: MemoryTarget;
    binding: DreamBinding;
    mutations: Map<string, DreamMutation>;
}
interface DreamPass {
    stores: Map<string, DreamPassStore>;
    closed: boolean;
    conflict: boolean;
}
interface MemoryMutationContext {
    origin?: 'user';
    sessionId?: string;
}
export declare const createAgentMemoryRuntime: (deps: MemoryRuntimeDependencies) => {
    read: (target: MemoryTarget) => Promise<MemoryDocument>;
    readAll: (projectId: string | null) => Promise<{
        global: MemoryEntry[];
        project: MemoryEntry[];
        globalFailed: boolean;
        projectFailed: boolean;
    }>;
    create: (target: MemoryTarget, value: MemoryWriteInput) => Promise<{
        entry: {
            id: string;
            type: import("./contracts.js").MemoryType;
            createdAt: number;
            flagged?: boolean;
            sessionId?: string;
            title: string;
            body: string;
            updatedAt: number;
        };
        entries: MemoryEntry[];
        replaced: boolean;
        related?: undefined;
    } | {
        entry: MemoryEntry;
        entries: MemoryEntry[];
        replaced: boolean;
        related: MemoryEntry[];
    }>;
    update: (target: MemoryTarget, memoryId: string | undefined, patch: MemoryWriteInput, context?: MemoryMutationContext) => Promise<{
        entry: {
            id: string;
            title: string;
            body: string;
            type: import("./contracts.js").MemoryType;
            createdAt: number;
            flagged?: boolean;
            sessionId?: string;
            updatedAt: number;
        };
        entries: MemoryEntry[];
    } | null>;
    remove: (target: MemoryTarget, memoryId: string | undefined, context?: MemoryMutationContext) => Promise<{
        deleted: boolean;
        entries: MemoryEntry[];
    }>;
    importEntry: (target: MemoryTarget, id: string, value: MemoryEntry | null, matches: (entry: MemoryEntry | null) => boolean, targetStillMatches: () => boolean) => Promise<"applied" | "changed" | "invalid" | "unavailable">;
    readSyncEntries: (target: MemoryTarget) => Promise<MemoryDocument>;
    subscribe: (listener: (hint?: {
        origin: 'user';
    }) => void) => () => void;
    resolveTarget: (target: MemoryTarget) => ResolvedMemoryTarget;
    readDreamState: (target: MemoryTarget) => Promise<DreamState>;
    getDreamBinding: (target: MemoryTarget) => Promise<DreamBinding | null>;
    matchesDreamBinding: (target: MemoryTarget, expected: DreamBinding) => Promise<boolean>;
    beginDreamPass: (sessionId: string, targets: {
        target: MemoryTarget;
        binding: DreamBinding;
    }[]) => void;
    endDreamPass: (sessionId: string) => Promise<DreamPass | null>;
    assertDreamMayCreate: (sessionId?: string) => void;
    recordDream: (target: MemoryTarget, { lastRunAt, record, snapshot, after }: DreamWriteInput, expected?: DreamBinding, detached?: boolean) => Promise<StoredDreamState>;
    undoDream: (target: MemoryTarget, hint?: {
        origin: 'user';
    }) => Promise<{
        entries: MemoryEntry[];
        record: {
            finishedAt: number;
            status: "done" | "failed";
            merged: number;
            removed: number;
            rewritten: number;
            error: string | null;
            toDocs: string[];
            undone: boolean;
        };
    } | null>;
    adoptProjectMemory: (sourceKey: string, targetKey: string) => Promise<void>;
};
export type AgentMemoryRuntime = ReturnType<typeof createAgentMemoryRuntime>;
export {};

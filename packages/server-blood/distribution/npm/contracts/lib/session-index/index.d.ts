import { z } from 'zod';
import { type PermissionMode } from '../permission-auto-accept/modes.js';
import { type SessionWalkLink } from '../session-lineage.js';
import type { JsonValue } from '../shared/json-values.js';
export interface IndexedSession {
    model?: string | undefined;
    tokens?: number | undefined;
    cacheReadTokens?: number | undefined;
    cost?: number | undefined;
    poolId?: string | undefined;
    id: string;
    parentID: string | null;
    walkLink?: SessionWalkLink | undefined;
    kind: string | null;
    directory: string;
    title: string;
    created: number;
    updated: number;
    idle: number;
    archived: number | null;
    pinned: boolean;
    pin: {
        at: number;
        list: string | null;
    } | null;
    inWork: boolean;
    hidden: boolean;
    leadDirectory: string | null;
    permissionMode: PermissionMode | null;
}
export type SessionIndexState = 'empty' | 'building' | 'ready' | 'stale';
export type SessionIndexChange = {
    before: IndexedSession | null;
    after: IndexedSession | null;
};
export type ArchiveOverlay = Record<string, number | null> | null;
interface ListPage {
    data: JsonValue[];
    next: string | null;
}
export interface SessionIndexDependencies {
    listPage: (cursor: string | null) => Promise<ListPage>;
    getSession: (sessionID: string) => Promise<JsonValue | null>;
    readArchiveOverlay: () => Promise<ArchiveOverlay>;
    onEntry?: (entry: IndexedSession, record: JsonValue) => void;
    onChange?: (change?: SessionIndexChange) => void;
    onStale?: () => void;
    refreshDelayMs?: number;
    refreshConcurrency?: number;
    maxPages?: number;
}
export declare const sessionTokenCount: z.ZodPipe<z.ZodObject<{
    input: z.ZodNumber;
    output: z.ZodNumber;
    reasoning: z.ZodNumber;
    cache: z.ZodObject<{
        read: z.ZodNumber;
        write: z.ZodNumber;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodTransform<number, {
    input: number;
    output: number;
    reasoning: number;
    cache: {
        read: number;
        write: number;
    };
}>>;
export declare const activityTime: (entry: Pick<IndexedSession, 'idle' | 'updated' | 'created'>) => number;
export declare const archivedWithOverlay: (sessionID: string, recordArchived: number | null, overlay: ArchiveOverlay) => number | null;
export declare const toIndexedSession: (value: JsonValue, overlay: ArchiveOverlay) => IndexedSession | null;
export declare function createSessionIndex({ listPage, getSession, readArchiveOverlay, onEntry, onChange, onStale, refreshDelayMs, refreshConcurrency, maxPages, }: SessionIndexDependencies): {
    rebuild: () => Promise<boolean>;
    created(record: JsonValue): void;
    onUsage(listener: (entry: IndexedSession) => void): () => boolean;
    observe(payload: JsonValue | undefined): void;
    touch(sessionID: string): void;
    markStale(): void;
    settle: () => Promise<void>;
    whenSettled(): Promise<boolean>;
    state: () => SessionIndexState;
    whenReady: () => Promise<boolean>;
    get: (sessionID: string) => IndexedSession | null;
    currentWalkLink: (sessionID: string) => SessionWalkLink | undefined;
    entries: () => Iterable<IndexedSession>;
    tree(root: string): Iterable<IndexedSession>;
    leads: () => Iterable<IndexedSession>;
};
export type SessionIndex = ReturnType<typeof createSessionIndex>;
export {};

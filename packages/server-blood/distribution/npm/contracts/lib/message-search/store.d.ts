import type { SQLOutputValue } from 'node:sqlite';
import type { SearchOptions, SessionSearchOptions } from './contracts.js';
import type { SqliteConnection } from './sqlite.js';
type ForwardedSearchOptions<T> = Omit<{
    [Key in keyof T]: T[Key] | undefined;
}, 'query' | 'limit'> & {
    match: string;
    limit: number;
};
type StoreSearchOptions = ForwardedSearchOptions<SearchOptions>;
type StoreSessionSearchOptions = ForwardedSearchOptions<SessionSearchOptions> & {
    withTotals?: boolean;
};
interface SessionUpdate {
    id: string;
    directory: string;
    title?: string | null;
    createdAt?: number | null | undefined;
    archivedAt?: number | null | undefined;
    lifecycleKnown?: boolean;
}
export interface IndexedMessage {
    id: string;
    messageId?: string;
    sessionId: string;
    role: NonNullable<SearchOptions['role']>;
    createdAt: number;
    text: string;
}
export interface SessionSearchTotals {
    sessions: number;
    byDirectory: Record<string, number | string>;
}
export declare const MATCH_START = "\uE000";
export declare const MATCH_END = "\uE001";
export declare const toSearchTerms: (query: string) => string[];
export declare const toMatchExpression: (query: string) => string | null;
export declare const buildSnippet: (text: SQLOutputValue | undefined, terms: readonly string[], radius?: number) => string;
export declare const countMatches: (text: SQLOutputValue | undefined, terms: readonly string[]) => number;
export declare const openMessageSearchStore: (connection: SqliteConnection) => {
    readSession: (sessionId: string) => {
        [x: string]: SQLOutputValue;
    } | null;
    upsertSession: ({ id, directory, title, createdAt, archivedAt, lifecycleKnown }: SessionUpdate) => void;
    setArchiveState: (sessionId: string, archivedAt: SQLOutputValue | undefined) => void;
    renameSession: (sessionId: string, title: string) => void;
    moveSession: (sessionId: string, directory: string) => void;
    resetSession: (sessionId: string, revertId: string | null) => void;
    deleteSession: (sessionId: SQLOutputValue) => void;
    putMessages: (rows: readonly IndexedMessage[]) => void;
    setCursor: (sessionId: string, role: 'user' | 'assistant', cursor: string, anchorId: string) => void;
    markSynced: (sessionId: string, updatedAt: number | null) => void;
    sessionIds: () => SQLOutputValue[];
    counts: () => {
        sessions: string | number | bigint | NodeJS.NonSharedUint8Array;
        messages: string | number | bigint | NodeJS.NonSharedUint8Array;
        lifecycleComplete: boolean;
    };
    markLifecycleComplete: () => void;
    search: ({ match, sessionId, directories, role, lifecycle, before, limit, order }: StoreSearchOptions) => {
        [x: string]: SQLOutputValue;
    }[];
    searchSessions: ({ match, directories, role, lifecycle, before, limit, exclude, withTotals }: StoreSessionSearchOptions) => {
        hits: (Record<string, SQLOutputValue> & {
            sessionId: SQLOutputValue;
            matchCount: SQLOutputValue;
        })[];
        totals: SessionSearchTotals | null;
    };
    optimizeFts: () => void;
    close: (options?: {
        skipMaintenance?: boolean;
        reclaimSpace?: boolean;
    }) => void;
};
export type MessageSearchStore = ReturnType<typeof openMessageSearchStore>;
export type AsyncMessageSearchStore = {
    [K in keyof MessageSearchStore]: (...args: Parameters<MessageSearchStore[K]>) => Promise<ReturnType<MessageSearchStore[K]>>;
};
export type MessageSearchStoreLike = {
    [K in keyof MessageSearchStore]: (...args: Parameters<MessageSearchStore[K]>) => ReturnType<MessageSearchStore[K]> | Promise<ReturnType<MessageSearchStore[K]>>;
};
export {};

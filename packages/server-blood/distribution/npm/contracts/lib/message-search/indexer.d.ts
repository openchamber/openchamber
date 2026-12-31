import { z } from 'zod';
import type { MessageListInput, OpenCodeClient, SessionMessageGetInput } from '@opencode/client';
import type { SQLOutputValue } from 'node:sqlite';
import type { GlobalStreamEvent } from '../event-stream/global-hub.js';
import type { applyOwnedArchiveState } from '../opencode/proxy.js';
import type { MessageSearchStoreLike } from './store.js';
declare const sessionSchema: z.ZodObject<{
    id: z.ZodString;
    parentID: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    metadata: z.ZodOptional<z.ZodUnknown>;
    title: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    location: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        directory: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>;
    time: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        created: z.ZodOptional<z.ZodNumber>;
        updated: z.ZodOptional<z.ZodNumber>;
        archived: z.ZodOptional<z.ZodOptional<z.ZodNullable<z.ZodNumber>>>;
    }, z.core.$strip>>>;
    revert: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        messageID: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strip>>>;
}, z.core.$strip>;
type StoredIdentifier = NonNullable<SQLOutputValue>;
type Session = z.output<typeof sessionSchema>;
export type IndexerSession = Session;
type ArchiveTimes = Record<string, number | null> | null;
export interface IndexerClient {
    session: {
        get: OpenCodeClient['session']['get'];
        list: OpenCodeClient['session']['list'];
        message: {
            get(input: Omit<SessionMessageGetInput, 'messageID'> & {
                messageID: StoredIdentifier;
            }): ReturnType<OpenCodeClient['session']['message']['get']>;
        };
    };
    message: {
        list(input: Omit<MessageListInput, 'cursor'> & {
            cursor?: StoredIdentifier | undefined;
        }): ReturnType<OpenCodeClient['message']['list']>;
    };
}
export interface IndexerOptions {
    store: MessageSearchStoreLike;
    createClient: (directory: string) => IndexerClient;
    pageSize?: number;
    liveDebounceMs?: number;
    backfillPauseMs?: number;
    getArchivedSessions?: () => Promise<ArchiveTimes>;
    listRootSessions?: (() => Promise<IndexerSession[] | null>) | undefined;
    applyOwnedArchiveState?: typeof applyOwnedArchiveState<Session>;
    logger?: Pick<Console, 'warn'>;
}
export declare const createMessageSearchIndexer: ({ store, createClient, pageSize, liveDebounceMs, backfillPauseMs, getArchivedSessions, listRootSessions, applyOwnedArchiveState, logger, }: IndexerOptions) => {
    processPayload(payload: ReturnType<GlobalStreamEvent['translated']>[number], directory?: string): Promise<void> | undefined;
    onConnected(): void;
    processArchiveEvent(payload: GlobalStreamEvent['payload']): Promise<void> | undefined;
    status(): Promise<{
        sessions: string | number | bigint | NodeJS.NonSharedUint8Array;
        messages: string | number | bigint | NodeJS.NonSharedUint8Array;
        lifecycleComplete: boolean;
        backfill: {
            state: string;
            total: number;
            done: number;
            queued: number;
        };
    }>;
    idle: () => Promise<void>;
    syncSession: (sessionId: string, directoryHint: string, options?: {
        retried?: boolean;
    }) => Promise<void>;
    stop(): void;
};
export {};

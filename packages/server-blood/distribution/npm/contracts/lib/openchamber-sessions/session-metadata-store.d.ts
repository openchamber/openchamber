import { z } from 'zod';
import type { OpenCodeClientOptions } from './opencode-client.js';
import type { SessionClient } from './opencode-client-contract.js';
import type { FileStoreOptions } from './contracts.js';
import type { JsonValue } from '@opencode/client';
declare const metadataSchema: z.ZodObject<{}, z.core.$loose>;
export type SessionMetadata = z.infer<typeof metadataSchema>;
export declare const mergeMetadataPatch: (current: SessionMetadata | JsonValue | undefined, patch: SessionMetadata | JsonValue) => SessionMetadata;
export declare const isSessionNotFound: (error: unknown) => error is {
    _tag: 'SessionNotFoundError';
};
export interface MetadataReadOptions {
    directory?: string;
    signal?: AbortSignal | undefined;
}
export interface OpenCodeSessionMetadata {
    read: (sessionID: string, options?: MetadataReadOptions, mode?: 'update') => Promise<SessionMetadata | null>;
    write: (sessionID: string, metadata: SessionMetadata | undefined, options?: {
        directory?: string;
    }) => Promise<void>;
}
interface OpenCodeMetadataOptions {
    buildOpenCodeUrl: (route: string, query: string) => string;
    getOpenCodeAuthHeaders: () => NonNullable<OpenCodeClientOptions['headers']>;
    createOpenCodeClient?: (options: OpenCodeClientOptions) => SessionClient;
}
export declare const createOpenCodeSessionMetadata: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, createOpenCodeClient, }: OpenCodeMetadataOptions) => OpenCodeSessionMetadata;
interface SessionMetadataStoreOptions extends FileStoreOptions {
    openCode: OpenCodeSessionMetadata;
    prepareTakeover?: (sessionID: string, before: SessionMetadata | undefined, after: SessionMetadata) => Promise<(() => Promise<void>) | undefined>;
    withStoredFields?: (sessionID: string, metadata: SessionMetadata) => Promise<SessionMetadata>;
}
export type MetadataDecider = (current: SessionMetadata | undefined) => SessionMetadata | null;
export declare function compareAndSetMetadata(expected: SessionMetadata, patch: SessionMetadata, update: (decide: MetadataDecider) => Promise<{
    metadata: SessionMetadata | undefined;
}>): Promise<{
    metadata: SessionMetadata | undefined;
    conflict: boolean;
}>;
export declare const createSessionMetadataStore: ({ dataDir, openCode, prepareTakeover, withStoredFields, fsPromises, now, }: SessionMetadataStoreOptions) => {
    get: (sessionID: string | null, { directory, signal }?: MetadataReadOptions) => Promise<SessionMetadata>;
    setSessionMetadata: (sessionID: string, patch: SessionMetadata, { directory }?: MetadataReadOptions) => Promise<SessionMetadata>;
    updateSessionMetadata: (sessionID: string, decide: MetadataDecider, { directory }?: MetadataReadOptions) => Promise<{
        metadata: SessionMetadata;
        changed: boolean;
    }>;
    listUnmigrated: () => Promise<{
        [k: string]: SessionMetadata;
    }>;
    legacyPath: string;
};
export {};

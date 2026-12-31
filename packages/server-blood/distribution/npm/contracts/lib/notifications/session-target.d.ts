import type { JsonValue, StoredSessionMetadata } from './contracts.js';
import type { JsonObject } from '../shared/json-values.js';
export declare const buildSessionDeepLinkUrl: (sessionId: string | undefined, messageId?: string | undefined) => string;
export declare const workflowRunOfQuestion: (sessionId: string | undefined, askId: string | null) => string | undefined;
export declare const buildQuestionDeepLinkUrl: (sessionId: string | undefined, askId: string | null, directory?: string | undefined) => string;
type TargetMetadata = StoredSessionMetadata | JsonValue | undefined;
export declare const resolveReplyTarget: (info: {
    id?: unknown;
} | null | undefined, readMetadata: () => Promise<TargetMetadata>) => Promise<string | undefined>;
export declare const createTurnReplies: (limit: number) => {
    peek: (sessionId: string) => string | undefined;
    remember(sessionId: string, messageId: string): void;
    take(sessionId: string): string | undefined;
    forget(sessionId: string): void;
    forgetAll(): void;
};
type MetadataRead = (sessionId: string, options?: {
    signal?: AbortSignal;
}) => Promise<StoredSessionMetadata | undefined>;
type SessionRecordRead = (sessionId: string, directory: string | undefined, spaceId: string | null) => Promise<JsonObject | null>;
export declare const createTargetMetadataReader: (readSessionMetadata: MetadataRead | null, fetchSessionRecord: SessionRecordRead) => (sessionId: string, directory: string | undefined, spaceId: string | null) => Promise<TargetMetadata>;
export {};

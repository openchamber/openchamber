import type { OpenCode } from '@opencode/client';
import type { ScheduledWorktreeCleanup } from '../projects/contracts.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
export declare const createSessionRunWait: ({ readWorktreeIdentity, readSessionMetadata, cleanupPause }: {
    readWorktreeIdentity: (directory: string) => Promise<string | null>;
    readSessionMetadata: (sessionID: string, options: {
        signal: AbortSignal;
    }) => Promise<SessionMetadata | null | undefined>;
    cleanupPause: (signal: AbortSignal) => Promise<void>;
}) => ({ client, record, baseUrl, authHeaders, signal }: {
    client: ReturnType<typeof OpenCode.make>;
    record: ScheduledWorktreeCleanup;
    baseUrl: string;
    authHeaders: Record<string, string>;
    signal: AbortSignal;
}) => Promise<boolean>;

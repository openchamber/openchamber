import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { SessionMetadata } from '@opencode/client';
export declare function publishedAnswer(metadata: SessionMetadata | undefined, id: string): {
    id: string;
    text: string;
    completed: number;
} | undefined;
export declare function replyTurn(client: SessionClient, sessionID: string, id: string, signal: AbortSignal): Promise<{
    outcome: string | undefined;
    created: number;
} | undefined>;

import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { QuietCompaction } from '../event-stream/quiet-compaction.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { IndexedSession } from '../session-index/index.js';
export declare const LEAD_CONTEXT_TOKENS = 160000;
interface AgentCompactionOptions {
    events: Pick<GlobalMessageStreamHub, 'subscribeEvent'>;
    indexed: (sessionId: string) => Pick<IndexedSession, 'kind' | 'poolId' | 'leadDirectory' | 'archived'> | null | undefined;
    compact: (sessionId: string) => Promise<void>;
    readSettings: () => Promise<{
        leadsAutoCompact?: unknown;
    }>;
    now?: () => number;
}
export declare const createAgentCompaction: ({ events, indexed, compact, readSettings, now }: AgentCompactionOptions) => {
    stop: () => void;
};
interface AgentCompactionServerOptions extends Pick<AgentCompactionOptions, 'events' | 'readSettings'> {
    indexed: (sessionId: string) => IndexedSession | null | undefined;
    quiet: Pick<QuietCompaction, 'mark' | 'unmark'>;
    client: (directory: string) => SessionClient;
}
export declare const startAgentCompaction: ({ events, indexed, quiet, client, readSettings }: AgentCompactionServerOptions) => {
    stop: () => void;
};
export {};

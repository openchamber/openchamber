import type { OutboxEntry } from '../node-self/outbox.js';
import type { Delegations } from './delegations.js';
import type { Delivery } from './outbox-reader.js';
import type { NodeRecord } from './registry.js';
import type { WatchReports } from '../watch/contracts.js';
export type WorkflowAgentResults = (entry: OutboxEntry, node: NodeRecord) => Promise<Delivery>;
export declare function createResultDelivery({ delegations, buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived, watchReports, onSessionReport, workflowAgents, fetchImpl, logger }: {
    delegations: Pick<Delegations, 'find' | 'findClosed'>;
    watchReports?: WatchReports | undefined;
    onSessionReport?: ((parentSessionId: string) => void) | undefined;
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    isSessionArchived: (sessionId: string) => boolean | Promise<boolean>;
    workflowAgents?: () => WorkflowAgentResults | null;
    fetchImpl?: typeof fetch;
    logger?: {
        log?: (message: string) => void;
        warn?: (message: string) => void;
    };
}): (entry: OutboxEntry, node: NodeRecord) => Promise<Delivery>;

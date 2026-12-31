import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { Router } from '../shared/http-contracts.js';
type GoalApp = Pick<Router, 'put' | 'get' | 'delete'>;
export declare function registerSessionGoalRoutes(app: GoalApp, { getMetadata }: {
    getMetadata: (sessionId: string) => Promise<{
        metadata: SessionMetadata | undefined;
    }>;
}): void;
export {};

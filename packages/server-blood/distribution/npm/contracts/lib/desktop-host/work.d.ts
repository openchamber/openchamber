import type { Application, Request, Response } from '../shared/http-contracts.js';
import { createDesktopWorkReaders } from '../desktop-update-idle-status.js';
import { type SessionActivityOptions, type SessionActivityProbe } from '../opencode/session-activity.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { createSessionRuntime } from '../opencode/session-runtime.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { createWorkflowRuntime } from '../workflows/runtime.js';
export { createDesktopWorkReaders };
type WorkListener = (working: boolean | null) => void;
export declare function createDesktopWork({ connected, reconcileSessions, hasRunnableSession, hasRunnableWorkflow, readJobs, watchJobs, hasUnconfirmedSession }: {
    connected: () => boolean;
    reconcileSessions: (signal: AbortSignal) => Promise<ReadonlySet<string> | null>;
    hasRunnableSession: (unconfirmed: ReadonlySet<string>) => boolean;
    hasRunnableWorkflow: (unconfirmed: ReadonlySet<string> | null) => boolean;
    readJobs: (signal: AbortSignal) => ReturnType<SessionActivityProbe['fetchAllRunningBackgroundJobs']>;
    watchJobs?: (changed: () => void) => () => void;
    hasUnconfirmedSession?: (ids: ReadonlySet<string>) => boolean;
}): {
    subscribe: (listener: WorkListener) => () => void;
    changed: () => void;
    reconnect: () => void;
    disconnect: () => void;
    refreshJobs: () => Promise<void>;
};
export declare function createDesktopActivity({ buildOpenCodeUrl, getOpenCodeAuthHeaders, hub, isLocalOpenCode, client, sessions, workflows, isQuiet, onReconciled, }: Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'> & {
    hub: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'isConnected' | 'subscribeEvent'>;
    isLocalOpenCode: () => boolean;
    client: () => SessionClient;
    sessions: Pick<ReturnType<typeof createSessionRuntime>, 'adoptRunningSessions' | 'reconcileLocalPendingRequests' | 'hasRunnableSession' | 'canContinueLocalSession' | 'hasActiveLocalSessionIn'>;
    workflows: Pick<ReturnType<typeof createWorkflowRuntime>, 'hasRunnableWork'>;
    isQuiet: (id: string) => boolean;
    onReconciled: () => void;
}): {
    connect: () => Promise<void>;
    disconnect: () => void;
    ensureReady: () => Promise<boolean>;
    isReady: () => boolean;
    readJobs: () => Promise<import("../opencode/session-activity.js").RunningSessionJob[] | null | undefined>;
    changed: () => void;
    registerRoute: (app: Application, { hasDesktopRuntimeConfig, isAuthorized }: {
        hasDesktopRuntimeConfig: boolean;
        isAuthorized: (req: Request, res: Response) => Promise<boolean> | boolean;
    }) => void;
};

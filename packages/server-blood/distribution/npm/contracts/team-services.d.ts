import type { createDispatchResultsRuntime } from './lib/dispatch-results/runtime.js';
import type { createWatchServer } from './lib/watch/server.js';
import type { createPrWatchRuntime } from './lib/pr-watch/runtime.js';
import type { createExtensionWaitsRuntime } from './lib/extension-waits/runtime.js';
import type { createWorkflowAgentSessions } from './lib/workflows/agent-session.js';
import { createWorkflowServices } from './lib/workflows/services.js';
import { createPoolServer } from './lib/pools/server.js';
import type { createGlobalUiEventBroadcaster } from './lib/event-stream/index.js';
import type { GlobalMessageStreamHub } from './lib/event-stream/global-hub.js';
import type { createSessionContext } from './lib/session-lead/composition.js';
import type { createSessionArchive } from './lib/openchamber-sessions/session-archive.js';
import type { WorkflowAgentSessionOptions } from './lib/workflows/agent-session.js';
type Context = ReturnType<typeof createSessionContext>;
type PoolOptions = Parameters<typeof createPoolServer>;
type Workflows = Parameters<typeof createWorkflowServices>[0];
interface TeamOptions {
    dataDir: string;
    sessionLead: Context['sessionLead'];
    syncTeam: Context['sessionKnowledgeRuntime']['syncTeam'];
    client: PoolOptions[3];
    readSettings: PoolOptions[4];
    indexed: PoolOptions[6];
    archive: () => ReturnType<typeof createSessionArchive>;
    waitsOnAnswer: (sessionID: string) => boolean;
    events: GlobalMessageStreamHub;
    broadcast: ReturnType<typeof createGlobalUiEventBroadcaster>;
    agents: Omit<WorkflowAgentSessionOptions, 'globalEventHub' | 'recordOutput'>;
    workflows: Pick<Workflows, 'fsPromises' | 'path' | 'isEnabled' | 'onQuestionChange' | 'onWorkChanged' | 'pushQuestion' | 'readSettings' | 'webhooks'>;
}
export declare function createTeamServices({ dataDir, sessionLead, syncTeam, client, readSettings, indexed, archive, waitsOnAnswer, events, broadcast, agents, workflows }: TeamOptions): {
    watchRuntime: ReturnType<typeof createWatchServer>;
    dispatchResultsRuntime: ReturnType<typeof createDispatchResultsRuntime>;
    prWatchRuntime: ReturnType<typeof createPrWatchRuntime>;
    extensionWaitsRuntime: ReturnType<typeof createExtensionWaitsRuntime>;
    workflowAgentSessions: ReturnType<typeof createWorkflowAgentSessions>;
    workflowRuntime: ReturnType<typeof createWorkflowServices>;
    poolRuntime: ReturnType<typeof createPoolServer>;
};
export {};

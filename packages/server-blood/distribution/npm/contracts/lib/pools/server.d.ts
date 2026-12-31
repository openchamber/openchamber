import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { WorkflowAgentResults } from '../nodes/result-delivery.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { IndexedSession } from '../session-index/index.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import type { JsonValue } from '../shared/json-values.js';
import type { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import type { createWorkflowServices } from '../workflows/services.js';
import type { createPoolMailbox } from './mailbox.js';
import type { createPoolRuntime, SquadAnswer, SquadInput } from './runtime.js';
type Runtime = ReturnType<typeof createPoolRuntime>;
type Options = Parameters<typeof createPoolRuntime>[0];
export type SquadJob = {
    id: string;
    childSessionID?: string | undefined;
};
type Local = Omit<ReturnType<typeof createWorkflowAgentSessions>, 'runningJobs'> & {
    runningJobs?: ((sessionId: string) => Promise<readonly SquadJob[] | null | undefined>) | undefined;
};
export declare function createPoolServer(dataDir: string, local: Local, workflows: ReturnType<typeof createWorkflowServices>, client: () => SessionClient, settings: () => Promise<SettingsDocument>, changed: Options['changed'], indexed?: (sessionId: string) => Pick<IndexedSession, 'tokens' | 'cost' | 'updated'> | null | undefined, events?: Pick<GlobalMessageStreamHub, 'subscribeEvent'>, collect?: Options['collect'], team?: Options['team']): Omit<Runtime, 'executeAction' | 'shutdown'> & {
    mailbox: ReturnType<typeof createPoolMailbox>;
    recordLocalOutput(id: string, session: string, jobId: string, at: number): Promise<void>;
    readCaller: (sessionID: string) => ReturnType<SessionClient['session']['get']>;
    executeAction(action: string, input: SquadInput, owner?: string | null | undefined, bindWake?: ((id: string) => void) | undefined): Promise<SquadAnswer | JsonValue>;
    receive: WorkflowAgentResults;
    pendingWorkflowNodes: () => Promise<Set<string>>;
    shutdown(): Promise<void>;
};
export {};

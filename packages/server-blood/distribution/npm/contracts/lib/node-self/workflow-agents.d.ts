import { z } from 'zod';
import type { Application, Request } from '../shared/http-contracts.js';
import { type createWorkflowAgentSessions } from '../workflows/agent-session.js';
import type { AnswerSlot } from '../workflows/contracts.js';
import { machineAgentRequestSchema } from '../workflows/machine-agents.js';
import type { DispatchOutboxStore } from './outbox.js';
import type { HubCaller, ReadAgentsOff } from './routes.js';
import type { PendingStart } from './pending-starts.js';
import type { SlotReservation } from './slots.js';
import type { createPoolMailbox } from '../pools/mailbox.js';
type AgentRequest = z.infer<typeof machineAgentRequestSchema>;
type Sessions = Pick<ReturnType<typeof createWorkflowAgentSessions>, 'start' | 'followUp' | 'attach' | 'interrupt' | 'readUsage' | 'sessionGone' | 'hasPrompt'>;
export interface NodeWorkflowAgentsOptions {
    syncTeam?: ReturnType<typeof import('../session-knowledge/runtime.js').createSessionKnowledgeRuntime>['syncTeam'];
    poolMailbox?: ReturnType<typeof createPoolMailbox>;
    dataDir: string;
    sessions: Sessions;
    holdAnswer: (sessionId: string, slot: AnswerSlot) => () => void;
    outbox: () => DispatchOutboxStore | null;
    reserveSlot?: () => Promise<SlotReservation>;
    trackStart?: () => Promise<PendingStart>;
    schemaEnabled: () => Promise<boolean>;
    now?: () => number;
    logger?: {
        warn?: (message: string) => void;
    };
}
export declare const turnEntryId: (hub: string, turn: string) => string;
export declare function createNodeWorkflowAgents({ dataDir, sessions, holdAnswer, outbox, reserveSlot, trackStart, schemaEnabled, poolMailbox, syncTeam, now, logger }: NodeWorkflowAgentsOptions): {
    execute: (request: AgentRequest, caller: HubCaller, agentsOff?: boolean) => Promise<object>;
    close: () => void;
};
export declare function registerNodeWorkflowAgents(app: Application, { hubOf, agentsOff, ...options }: NodeWorkflowAgentsOptions & {
    hubOf: (req: Request) => Promise<HubCaller | null>;
    agentsOff: ReadAgentsOff;
}): {
    execute: (request: AgentRequest, caller: HubCaller, agentsOff?: boolean) => Promise<object>;
    close: () => void;
};
export {};

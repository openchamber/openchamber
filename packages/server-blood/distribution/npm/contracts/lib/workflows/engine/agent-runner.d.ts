import type { AnswerSlot, Execution, WorkflowCallWork, WorkflowRuntimeOptions } from '../contracts.js';
import type { WorkflowAgentCall } from '../sandbox.js';
import type { WorkflowAgent, WorkflowRun } from '../store.js';
interface AgentRunnerOptions {
    agentSessions: WorkflowRuntimeOptions['agentSessions'];
    answerSlots: Map<string, AnswerSlot>;
    persist: (run: WorkflowRun, options?: {
        immediate?: boolean;
    }) => Promise<void>;
    announce: (run: WorkflowRun) => void;
    log: (run: WorkflowRun, message: string) => void;
    now: () => number;
    maxAgentsPerRun: number;
}
export declare const createAgentRunner: ({ agentSessions, answerSlots, persist, announce, log, now, maxAgentsPerRun }: AgentRunnerOptions) => (run: WorkflowRun, execution: Execution, call: WorkflowAgentCall, reportWork: (state: WorkflowCallWork) => void) => Promise<WorkflowAgent['result']>;
export {};

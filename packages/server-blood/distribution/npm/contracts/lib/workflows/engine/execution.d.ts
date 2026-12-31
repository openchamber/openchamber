import type { Ending, Execution, WorkflowCallWork, WorkflowRuntimeOptions } from '../contracts.js';
import type { WorkflowScript } from '../script.js';
import type { WorkflowAgentCall, WorkflowReplyCall, WorkflowReplyResult } from '../sandbox.js';
import type { WorkflowAgent, WorkflowRun, WorkflowRunStore } from '../store.js';
import type { createWorkflowQuestions } from './questions.js';
interface ExecutionEngineOptions {
    store: WorkflowRunStore;
    active: Map<string, Execution>;
    agentSessions: WorkflowRuntimeOptions['agentSessions'];
    questions: ReturnType<typeof createWorkflowQuestions>;
    runAgent: (run: WorkflowRun, execution: Execution, call: WorkflowAgentCall, reportWork: (state: WorkflowCallWork) => void) => Promise<WorkflowAgent['result']>;
    reply: (run: WorkflowRun, call: WorkflowReplyCall) => Promise<WorkflowReplyResult>;
    persist: (run: WorkflowRun, options?: {
        immediate?: boolean;
    }) => Promise<void>;
    withRollback: (run: WorkflowRun, transition: () => Promise<void>) => Promise<void>;
    announce: (run: WorkflowRun, options?: {
        immediate?: boolean;
    }) => void;
    log: (run: WorkflowRun, message: string, notify?: boolean) => void;
    settleRun: (run: WorkflowRun, state: Ending['state'], ending: Omit<Ending, 'state'>) => Promise<void>;
    deliverReport: (run: WorkflowRun) => Promise<void>;
    stopParked: (run: WorkflowRun, reason: string) => Promise<{
        runId: string;
        state: WorkflowRun['state'];
    }>;
    parseBody: (script: string) => WorkflowScript;
    now: () => number;
    pid: number;
    readProcessStart: (pid: number) => Promise<string | null>;
    maxConcurrentAgents: number;
    onWorkChanged: () => void;
}
export declare const fileCarried: (run: WorkflowRun) => void;
export declare const createExecutionEngine: (options: ExecutionEngineOptions) => {
    admit: (run: WorkflowRun, { attempt, note }: {
        attempt: boolean;
        note?: string;
    }) => Promise<void>;
    shutdown: () => Promise<void>;
    hasReportsInFlight: () => boolean;
};
export {};

import type { JsonValue } from '../shared/json-values.js';
import type { WorkflowAnswerValue } from './contracts.js';
import type { WorkflowAgent, WorkflowStep } from './store.js';
export declare const MAX_CALL_NAME_LENGTH = 120;
export declare const MAX_QUESTION_LENGTH = 2000;
export declare const MAX_CHOICES = 12;
export declare const MAX_CHOICE_LENGTH = 200;
export declare const MAX_REPLY_LENGTH = 60000;
export interface WorkflowAgentCall {
    prompt: string;
    options: JsonValue;
    phase: string | null;
    occurrence: number;
}
export interface WorkflowAskCall {
    question: string;
    choices: string[] | null;
    phase: string | null;
    occurrence: number;
}
export interface WorkflowReplyCall {
    text: string;
    phase: string | null;
    occurrence: number;
}
export type WorkflowReplyResult = {
    url: string;
} | {
    error: string;
};
export type WorkflowStepReport = Pick<WorkflowStep, 'key' | 'name' | 'phase' | 'startedAt' | 'endedAt' | 'result' | 'error'>;
interface SandboxOptions {
    onNextJob?: ((index: number) => Promise<string | null>) | undefined;
    body: string;
    source?: string;
    typescript?: boolean;
    args?: unknown;
    runId: string;
    steps: Record<string, JsonValue>;
    snapshot?: Uint8Array | null;
    onAgent: (call: WorkflowAgentCall) => Promise<WorkflowAgent['result']>;
    onAsk: (call: WorkflowAskCall) => Promise<WorkflowAnswerValue>;
    onReply: (call: WorkflowReplyCall) => Promise<WorkflowReplyResult>;
    onRunnableChange?: (runnable: boolean) => void;
    onStep?: (step: WorkflowStepReport) => void;
    onStepReused?: (key: string) => void;
    onSnapshotRejected?: (message: string) => void;
    onPhase?: (title: string) => void;
    onLog?: (message: string) => void;
    onTiming?: (message: string) => void;
}
export type SandboxEnd = {
    kind: 'done';
    value: unknown;
} | {
    kind: 'suspended';
    state: Uint8Array;
};
export declare const workflowProgram: (body: string) => string;
export declare const runWorkflowSandbox: ({ onNextJob, body, source, typescript, args, runId, steps, snapshot, onAgent, onAsk, onReply, onRunnableChange, onStep, onStepReused, onSnapshotRejected, onPhase, onLog, onTiming, }: SandboxOptions) => {
    result: Promise<SandboxEnd>;
    suspend: () => Promise<boolean>;
    terminate: () => void;
};
export {};

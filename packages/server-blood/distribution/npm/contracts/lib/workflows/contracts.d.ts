import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
import type { DispatchOutcome } from '../dispatch-results/runtime.js';
import type { WorkTarget } from '../nodes/delegation.js';
import type { JsonValue } from '../shared/json-values.js';
import type { summarizeRun } from './engine/report.js';
import type { createRoundQueue } from './engine/round.js';
import type { createLimiter } from './limiter.js';
import type { runWorkflowSandbox } from './sandbox.js';
import type { WorkflowRunStore, WorkflowRun, WorkflowAgent } from './store.js';
import type { TriggerDetails } from './triggers/meta.js';
import type { PostWebhookReply } from './webhooks/reply.js';
export interface AgentModelRef {
    providerID: string;
    id: string;
    variant?: string;
}
export interface AgentPlacement {
    nodeId: string;
    name: string;
    directory: string;
}
export type WorkflowTurnOutcome = DispatchOutcome & {
    answer?: {
        value: unknown;
    } | undefined;
    idleId?: string | undefined;
    context?: string | undefined;
    leftRunning?: string[] | undefined;
};
export interface TurnUsage {
    model: string | null;
    usage: NonNullable<WorkflowAgent['usage']>;
}
export interface DeliveredTurn {
    nodeId: string;
    requestId?: string | undefined;
    runId: string;
    agentKey: string;
    turn: string;
    outcome: WorkflowTurnOutcome;
    usage: TurnUsage | null;
}
export interface TurnAddress {
    observe?: (state: 'active' | 'idle' | 'job') => void;
    parked?: (ids: string[]) => boolean | Promise<boolean>;
    reported?: () => boolean;
    coordinator?: boolean;
    runId?: string | undefined;
    agentKey?: string | undefined;
    schema?: WorkflowSchema | undefined;
    requestId?: string | undefined;
    readDelivered?: (sessionId: string, afterIdleId: string | null) => WorkflowTurnOutcome | undefined;
}
export interface PromptAdmission {
    team?: {
        authority: string;
        rules?: string | undefined;
    };
    id: string;
    afterIdleId?: string | null | undefined;
    beforePrompt: (afterIdleId: string | null) => Promise<void>;
}
export interface WorkflowAgentSessions {
    runsCommand?: (sessionId: string) => Promise<boolean>;
    start: (input: TurnAddress & {
        directory: string;
        parentSessionId: string | null;
        runId?: string;
        defaults?: {
            model: AgentModelRef | null;
            agent: string | null;
        };
        forkFromSessionId?: string | null;
        title: string;
        agent?: string | undefined;
        model?: string | undefined;
        approvedRound?: boolean;
        allowTools?: string[];
        readOnly?: boolean;
        remoteOwner?: {
            hub: string;
            hubLabel: string;
        } | undefined;
        target?: WorkTarget | undefined;
        text: string;
        signal: AbortSignal;
        onSession: (id: string) => void | Promise<void>;
        onPrompt?: (afterIdleId: string | null) => void | Promise<void>;
        onPlaced?: (placement: AgentPlacement | undefined) => Promise<void>;
        placement?: AgentPlacement | undefined;
        acquireTarget?: (nodeId: string | null) => Promise<() => void>;
        createId?: string | undefined;
        existingForkId?: string | undefined;
        admission?: PromptAdmission;
    }) => Promise<{
        sessionId: string;
        outcome: WorkflowTurnOutcome;
    }>;
    followUp: (input: TurnAddress & {
        directory: string;
        sessionId: string;
        text: string;
        signal: AbortSignal;
        onPrompt?: (afterIdleId: string | null) => void | Promise<void>;
        admission?: PromptAdmission;
    }) => Promise<WorkflowTurnOutcome>;
    attach: (input: TurnAddress & {
        directory: string;
        sessionId: string;
        afterIdleId: string | null;
        signal: AbortSignal;
        reported?: () => boolean;
    }) => Promise<WorkflowTurnOutcome>;
    interrupt: (directory: string, sessionId: string) => Promise<void>;
    readUsage: (input: {
        directory: string;
        sessionId: string;
    }) => Promise<TurnUsage | null>;
    createSession: (input: {
        directory: string;
        title: string;
    }) => Promise<string>;
    sessionGone: (input: {
        directory: string;
        sessionId: string;
        signal: AbortSignal;
    }) => Promise<boolean>;
    takeTurn?: (nodeId: string, turn: string) => void;
}
export type WorkflowText = Pick<string, 'length' | 'slice'>;
export interface WorkflowSchema {
    type?: unknown;
}
interface AgentOptionsInput {
    id?: unknown;
    forkFrom?: unknown;
    label?: unknown;
    agent?: unknown;
    model?: unknown;
    schema?: unknown;
    target?: unknown;
}
export type AgentOptions = Pick<WorkflowAgent, 'agent' | 'model'> & {
    id?: string;
    forkFrom?: string;
    label?: string;
    schema?: WorkflowSchema;
    target?: WorkTarget;
};
export type RunInput = {
    runId?: unknown;
};
export interface WorkflowInput extends RunInput {
    roundPlan?: unknown;
    name?: unknown;
    script?: unknown;
    args?: unknown;
    agent?: unknown;
    answer?: unknown;
    overwrite?: unknown;
}
export type RunTrigger = NonNullable<WorkflowRun['trigger']>;
export interface ProposeOptions {
    approved?: boolean;
    origin?: 'panel';
    trigger?: RunTrigger;
    note?: string;
    argsLimit?: number;
    readOnly?: boolean;
    savedName?: string;
    ownerless?: boolean;
    argsMode?: 'check' | 'defaults';
    fromTrigger?: boolean;
}
export interface TriggeredStart {
    directory: string;
    script: string;
    args: {
        trigger: TriggerDetails;
    };
    trigger: RunTrigger;
    note: string;
    savedName: string;
    argsLimit?: number;
    readOnly?: boolean;
}
export interface WorkflowScope {
    sessionId?: string | null;
    directory?: string | null | undefined;
    scriptDirectory?: string | null;
}
export interface AnswerSlot {
    schema: WorkflowSchema;
    submitted: boolean;
    value: unknown;
    onSubmit?: () => void;
    saveAnswer?: (value: JsonValue) => Promise<void>;
}
export interface WorkflowAnswerValue {
    choice: string | null;
    note: string;
}
export interface NamedCall {
    sessionId: string | null;
    seeded?: boolean;
}
export type WorkflowCallWork = 'local' | 'blocked' | {
    localSessionId: string;
};
export interface WorkflowCallActivity {
    state: WorkflowCallWork;
}
export interface Execution {
    round?: ReturnType<typeof createRoundQueue> | undefined;
    controller: AbortController;
    limiter: ReturnType<typeof createLimiter>;
    sessions: Set<string>;
    inflight: Set<Promise<WorkflowAgent['result']>>;
    runnable: boolean;
    callWork: Set<WorkflowCallActivity>;
    calls: Map<string, Promise<WorkflowAgent['result']>>;
    named: Map<string, NamedCall>;
    askWaiters: Map<string, (answer: WorkflowAnswerValue) => void>;
    stopReason: string | null;
    parkAs: 'waiting' | 'running' | null;
    parkedOn: Set<string>;
    parkTimer: ReturnType<typeof setTimeout> | null;
    sandbox: ReturnType<typeof runWorkflowSandbox> | null;
    finished: Promise<void> | null;
}
export interface WorkflowQuestionChange {
    type: 'waiting' | 'settled';
    sessionId: string | null;
    callId: string;
    title?: string;
    directory?: string;
    restored?: boolean;
}
export interface Ending {
    state: 'completed' | 'stopped' | 'failed' | 'declined';
    error?: string;
    result?: unknown;
    resume: boolean;
}
export interface SyntheticMessage {
    id: string;
    text: string;
    description: string;
    metadata: Record<string, string>;
    delivery: string;
    resume: boolean;
}
interface SyntheticReport extends SyntheticMessage {
    metadata: {
        source: string;
        runId: string;
        name: string;
        state: WorkflowRun['state'];
    };
}
export interface WorkflowRuntimeOptions {
    store: WorkflowRunStore;
    agentSessions: WorkflowAgentSessions;
    postSynthetic: (sessionId: string, body: SyntheticReport) => Promise<void>;
    broadcast?: (event: {
        type: 'openchamber:workflow-run';
        properties: {
            run: ReturnType<typeof summarizeRun>;
        };
    } | {
        type: 'openchamber:workflow-run-removed';
        properties: {
            runId: string;
            parentSessionId: string | null;
        };
    }, identity?: Pick<WorkflowRun, 'id'>) => void;
    isEnabled?: () => Promise<boolean>;
    startsWithoutApproval?: (sessionId: string) => Promise<boolean>;
    onQuestionChange?: (change: WorkflowQuestionChange) => void;
    onWorkChanged?: () => void;
    onTriggeredRunEnded?: (key: string) => void;
    webhooksForcedReadOnly?: () => boolean;
    postWebhookReply?: PostWebhookReply;
    fsPromises: Pick<typeof fs, 'readFile' | 'access' | 'mkdir' | 'writeFile' | 'readdir'>;
    path: Pick<typeof pathModule, 'join' | 'relative' | 'dirname'>;
    now?: () => number;
    sleep?: (duration: number) => Promise<void>;
    maxConcurrentAgents?: number;
    maxAgentsPerRun?: number;
    pid?: number;
    isProcessAlive?: (pid: number) => boolean;
    readProcessStart?: (pid: number) => Promise<string | null>;
}
export declare const isAgentOptions: (value: unknown) => value is AgentOptionsInput;
export declare const isWorkflowSchema: (value: unknown) => value is WorkflowSchema;
export declare const isAnswerWrapper: (value: unknown) => value is {
    value?: unknown;
};
export declare const isWorkflowText: (value: unknown) => value is WorkflowText;
export declare const hasErrorCode: (value: unknown) => value is {
    code?: unknown;
};
export declare const hasErrorStatus: (value: unknown) => value is {
    status?: unknown;
};
export declare const hasErrorMessage: (value: unknown) => value is {
    message?: unknown;
};
export {};

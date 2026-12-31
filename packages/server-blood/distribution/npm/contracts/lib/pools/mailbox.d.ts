import { z } from 'zod';
import type { DispatchOutboxStore } from '../node-self/outbox.js';
import type { WorkflowAgentResults } from '../nodes/result-delivery.js';
import type { MachineAgentPort } from '../workflows/machine-agents.js';
import type { SyntheticMessage } from '../workflows/contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { createPoolRuntime } from './runtime.js';
export declare const reply: z.ZodObject<{
    id: z.ZodString;
    directory: z.ZodString;
    page: z.ZodJSONSchema;
    error: z.ZodOptional<z.ZodString>;
    chunk: z.ZodOptional<z.ZodObject<{
        index: z.ZodNumber;
        last: z.ZodBoolean;
        text: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const workerNotice: z.ZodObject<{
    fence: z.ZodString;
    directory: z.ZodString;
    runId: z.ZodString;
    agentKey: z.ZodString;
    sessionId: z.ZodString;
    id: z.ZodString;
    kind: z.ZodEnum<{
        knowledge: "knowledge";
        message: "message";
    }>;
    text: z.ZodString;
}, z.core.$strip>;
export declare function noticeBody({ id, text, kind, runId }: z.infer<typeof workerNotice>): SyntheticMessage;
export interface Route {
    coordinator?: boolean | undefined;
    runId: string;
    agentKey: string;
    hub: string;
    directory: string;
    requestId?: string | undefined;
}
export declare function createPoolMailbox(post: (session: string, message: SyntheticMessage) => Promise<void>, enabled: () => Promise<boolean>): {
    bind: (session: string, route: Route, outbox: () => DispatchOutboxStore | null) => () => void;
    exchange: (session: string, poolId: string, input: JsonValue, action: string, poolFence?: string, reportId?: string) => Promise<string | number | true | z.JSONType[] | {
        [key: string]: z.JSONType;
    }>;
    answer: (hub: string, input: z.infer<typeof reply>) => void;
    notice: (hub: string, input: z.infer<typeof workerNotice>) => Promise<void>;
    recordOutput: (runId: string, sessionId: string, jobId: string, at: number) => Promise<void>;
    active: (session: string) => boolean;
    observe: (session: string, activity: 'active' | 'idle' | 'job') => Promise<void> | undefined;
    coordinating: (session: string) => boolean | undefined;
    poolOf: (session: string) => string | undefined;
};
type Runtime = ReturnType<typeof createPoolRuntime>;
type KnowledgePools = Pick<Runtime, 'recordOutput'> & Partial<Pick<Runtime, 'observeRemote'>> & {
    workerAction: (...args: Parameters<Runtime['workerAction']>) => unknown;
};
export declare function receivePoolKnowledge(fallback: WorkflowAgentResults, pools: KnowledgePools, machines: () => MachineAgentPort | null, enabled: () => Promise<boolean>): WorkflowAgentResults;

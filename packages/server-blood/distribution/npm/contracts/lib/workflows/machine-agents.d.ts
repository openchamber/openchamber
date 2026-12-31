import { z } from 'zod';
import type { WorkTarget } from '../nodes/delegation.js';
import type { JsonValue } from '../shared/json-values.js';
import type { AgentPlacement, WorkflowAgentSessions, WorkflowSchema } from './contracts.js';
export declare const MACHINE_AGENT_PATH = "/api/openchamber/node/workflow-agent";
export declare const REARM_MS = 60000;
export declare const SLOT_RETRY_MS = 10000;
export declare const MACHINE_RETRY_MS = 10000;
export declare const machineAgentRequestSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.team-rules">;
    input: z.ZodObject<{
        directory: z.ZodLiteral<"">;
        rules: z.ZodString;
        members: z.ZodArray<z.ZodObject<{
            sessionId: z.ZodString;
            owner: z.ZodString;
        }, z.core.$strip>>;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.pool-reply">;
    input: z.ZodObject<{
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
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.pool-notice">;
    input: z.ZodObject<{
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
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.start">;
    input: z.ZodObject<{
        runId: z.ZodString;
        agentKey: z.ZodString;
        directory: z.ZodString;
        schema: z.ZodOptional<z.ZodCustom<WorkflowSchema, WorkflowSchema>>;
        coordinator: z.ZodOptional<z.ZodBoolean>;
        requestId: z.ZodString;
        team: z.ZodOptional<z.ZodObject<{
            authority: z.ZodString;
            rules: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        title: z.ZodString;
        agent: z.ZodOptional<z.ZodString>;
        model: z.ZodOptional<z.ZodString>;
        allowTools: z.ZodDefault<z.ZodArray<z.ZodString>>;
        readOnly: z.ZodDefault<z.ZodBoolean>;
        text: z.ZodString;
        forkFromSessionId: z.ZodDefault<z.ZodNullable<z.ZodString>>;
        requireSlot: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.follow-up">;
    input: z.ZodObject<{
        runId: z.ZodString;
        agentKey: z.ZodString;
        directory: z.ZodString;
        schema: z.ZodOptional<z.ZodCustom<WorkflowSchema, WorkflowSchema>>;
        coordinator: z.ZodOptional<z.ZodBoolean>;
        requestId: z.ZodString;
        team: z.ZodOptional<z.ZodObject<{
            authority: z.ZodString;
            rules: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        sessionId: z.ZodString;
        text: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.attach">;
    input: z.ZodObject<{
        runId: z.ZodString;
        agentKey: z.ZodString;
        directory: z.ZodString;
        schema: z.ZodOptional<z.ZodCustom<WorkflowSchema, WorkflowSchema>>;
        coordinator: z.ZodOptional<z.ZodBoolean>;
        requestId: z.ZodOptional<z.ZodString>;
        sessionId: z.ZodString;
        afterIdleId: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.interrupt">;
    input: z.ZodObject<{
        directory: z.ZodString;
        sessionId: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.cancel-admission">;
    input: z.ZodObject<{
        directory: z.ZodString;
        requestId: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"workflow-agent.usage">;
    input: z.ZodObject<{
        directory: z.ZodString;
        sessionId: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>], "action">;
export type MachineAgentRequest = z.input<typeof machineAgentRequestSchema>;
export interface MachineAgentPort {
    candidates: (input: {
        target: WorkTarget;
        directory: string;
        model: string | null;
        squad?: boolean;
        coordinator?: boolean;
    }) => Promise<(AgentPlacement | null)[]>;
    requireCoordinator?: (node: string) => Promise<void>;
    call: (nodeId: string, request: MachineAgentRequest) => Promise<JsonValue>;
    drain: (nodeId: string) => void;
}
export type MachinePlacementPort = Omit<MachineAgentPort, 'candidates'> & {
    candidates: (...input: Parameters<MachineAgentPort['candidates']>) => Promise<Iterable<AgentPlacement | null>>;
};
export declare const turnFieldsSchema: z.ZodObject<{
    turn: z.ZodString;
    idleId: z.ZodOptional<z.ZodString>;
    context: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
    requestId: z.ZodOptional<z.ZodString>;
    errorMessage: z.ZodString;
    answer: z.ZodOptional<z.ZodObject<{
        value: z.ZodUnknown;
    }, z.core.$strip>>;
    usage: z.ZodNullable<z.ZodObject<{
        model: z.ZodNullable<z.ZodString>;
        usage: z.ZodObject<{
            cost: z.ZodNumber;
            input: z.ZodNumber;
            output: z.ZodNumber;
            reasoning: z.ZodNumber;
            cacheRead: z.ZodNumber;
            cacheWrite: z.ZodNumber;
        }, z.core.$strip>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type TurnFields = z.infer<typeof turnFieldsSchema>;
export declare const agentTurnKey: (sessionId: string, afterIdleId: string | null) => string;
export declare function createWorkflowAgentRouter({ local, machines, rearmMs, retryMs, slotRetryMs }: {
    local: WorkflowAgentSessions;
    machines: () => MachinePlacementPort | null;
    rearmMs?: number;
    retryMs?: number;
    slotRetryMs?: number;
}): WorkflowAgentSessions;

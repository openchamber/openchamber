import { z } from 'zod';
import type { DispatchResultsOptions } from '../dispatch-results/runtime.js';
import type { createSessionMetadataStore } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionDirectoryCanonicalizer } from '../opencode/directory-canonicalization.js';
import type { createSessionActivityProbe, SessionActivityOptions } from '../opencode/session-activity.js';
import type { PromptAdmission, SyntheticMessage, WorkflowTurnOutcome } from './contracts.js';
import type { WorkflowClientFactory } from './opencode-client.js';
declare const permissionRuleSchema: z.ZodObject<{
    action: z.ZodString;
    resource: z.ZodString;
    effect: z.ZodEnum<{
        allow: "allow";
        ask: "ask";
        deny: "deny";
    }>;
}, z.core.$strip>;
export interface WorkflowAgentSessionOptions {
    sharesFilesystem?: () => boolean;
    recordOutput?: (runId: string, sessionId: string, jobId: string, at: number) => Promise<void>;
    buildOpenCodeUrl: SessionActivityOptions['buildOpenCodeUrl'];
    getOpenCodeAuthHeaders: SessionActivityOptions['getOpenCodeAuthHeaders'];
    knownWalkLink?: SessionActivityOptions['knownWalkLink'];
    waitForOpenCodeReady?: (timeoutMs: number, pollMs: number) => Promise<void>;
    globalEventHub: Pick<DispatchResultsOptions['globalEventHub'], 'subscribeEvent'>;
    createClient?: WorkflowClientFactory;
    fetchImpl?: typeof fetch;
    pollMs?: number;
    getSessionDirectoryCanonicalizer?: SessionDirectoryCanonicalizer | null;
    updateSessionMetadata?: ReturnType<typeof createSessionMetadataStore>['updateSessionMetadata'];
}
export declare const WORKFLOW_PARKED = "workflow-parked";
export declare class WorkflowAgentStopped extends Error {
    constructor();
}
type PermissionRule = z.infer<typeof permissionRuleSchema>;
export declare const readOnlyAgentRules: (agentRules: PermissionRule[], allowTools: string[]) => PermissionRule[];
export declare const createWorkflowAgentSessions: ({ recordOutput, sharesFilesystem, buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, waitForOpenCodeReady, globalEventHub, createClient, fetchImpl, pollMs, getSessionDirectoryCanonicalizer, updateSessionMetadata, }: WorkflowAgentSessionOptions) => {
    start: (input: import("./contracts.js").TurnAddress & {
        directory: string;
        parentSessionId: string | null;
        runId?: string;
        defaults?: {
            model: import("./contracts.js").AgentModelRef | null;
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
        target?: import("../nodes/delegation.js").WorkTarget | undefined;
        text: string;
        signal: AbortSignal;
        onSession: (id: string) => void | Promise<void>;
        onPrompt?: (afterIdleId: string | null) => void | Promise<void>;
        onPlaced?: (placement: import("./contracts.js").AgentPlacement | undefined) => Promise<void>;
        placement?: import("./contracts.js").AgentPlacement | undefined;
        acquireTarget?: (nodeId: string | null) => Promise<() => void>;
        createId?: string | undefined;
        existingForkId?: string | undefined;
        admission?: PromptAdmission;
    }) => Promise<{
        sessionId: string;
        outcome: WorkflowTurnOutcome;
    }>;
    createSession: (input: {
        directory: string;
        title: string;
    }) => Promise<string>;
    followUp: (input: import("./contracts.js").TurnAddress & {
        directory: string;
        sessionId: string;
        text: string;
        signal: AbortSignal;
        onPrompt?: (afterIdleId: string | null) => void | Promise<void>;
        admission?: PromptAdmission;
    }) => Promise<WorkflowTurnOutcome>;
    attach: (input: import("./contracts.js").TurnAddress & {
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
    }) => Promise<import("./contracts.js").TurnUsage | null>;
    sessionGone: (input: {
        directory: string;
        sessionId: string;
        signal: AbortSignal;
    }) => Promise<boolean>;
    hasPrompt: (directory: string, sessionID: string, messageId: string, afterIdleId: string | null, signal: AbortSignal) => Promise<boolean>;
    postSynthetic: (sessionId: string, body: SyntheticMessage) => Promise<void>;
    runsCommand: (sessionId: string) => Promise<boolean>;
    runningJobs: ReturnType<typeof createSessionActivityProbe>['fetchRunningBackgroundJobs'];
    stop: () => void;
};
export {};

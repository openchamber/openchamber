import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { SessionKnowledgeDependencies } from './contracts.js';
interface ToolSettings {
    agentControlToolEnabled?: unknown;
    agentRenderToolEnabled?: unknown;
    agentSecretToolEnabled?: unknown;
    leadModelApprovalEnabled?: unknown;
}
type ManagedKnowledgeDependencies = Pick<SessionKnowledgeDependencies, 'projectContextRuntime' | 'agentMemoryRuntime' | 'resolveProjectId' | 'readExtensionInstructions' | 'readLeadBrief' | 'readCheckoutBranch' | 'readPlaceholderBranch' | 'readSessionMetadata' | 'persistSessionMetadata' | 'readTeamRules'> & {
    hasProjectActions: (directory: string) => Promise<boolean>;
    isManagedOpenCode: () => boolean;
    readExternalBridgeToken: () => string | null;
    readSettings: () => Promise<ToolSettings | null>;
    isAgentMemoryEnabled: () => Promise<boolean>;
    isWorkflowToolEnabled: () => Promise<boolean>;
    hasMachinesForAgents: () => Promise<boolean>;
    listWorktrees: (directory: string) => Promise<{
        path: string;
    }[]>;
    openCodeSessionClient: (directory: string) => SessionClient;
};
export declare const createManagedSessionKnowledgeRuntime: ({ isManagedOpenCode, readExternalBridgeToken, readSettings, isAgentMemoryEnabled, isWorkflowToolEnabled, hasMachinesForAgents, listWorktrees, openCodeSessionClient, hasProjectActions, ...dependencies }: ManagedKnowledgeDependencies) => {
    collect: (directory: string, pins?: import("./contracts.js").SessionPins | null, send?: {
        sessionId: string;
        nextAgent?: string | undefined;
    }) => Promise<{
        notes: import("./contracts.js").KnowledgeNote[] | undefined;
        plans: import("./contracts.js").KnowledgePlan[] | undefined;
        memory: import("./contracts.js").MemoryIndex;
        linking: boolean;
        naming: boolean;
        rendering: boolean;
        secrets: boolean;
        workflows: boolean;
        projectActions: boolean;
        machines: boolean;
        checkout: {
            directory: string;
            branch: string;
            placeholder: boolean;
        } | null;
        toolHost: boolean | null;
    }>;
    collectSummary: (directory: string, pins?: import("./contracts.js").SessionPins) => Promise<import("./contracts.js").KnowledgeSummary>;
    collectSummaryForSession: (sessionId: string, directory: string) => Promise<import("./contracts.js").KnowledgeSummary>;
    sync: (sessionId: string, directory: string, responseStyleInstruction?: string | null, nextAgent?: string) => Promise<boolean>;
    syncTeam: (sessionId: string, directory: string, update: {
        owner: string;
        hub?: string;
        rules?: string | undefined;
        authority?: string | undefined;
    }) => Promise<boolean>;
    syncLeadBrief: (sessionId: string, directory: string, decisions?: string) => Promise<boolean>;
    readPins: (session?: {
        metadata?: unknown;
    } | null) => import("./contracts.js").SessionPins;
    setPin: (sessionId: string, directory: string, kind: 'note' | 'plan', id: string, pinned: boolean, copy?: Pick<import("./contracts.js").PinCopy, 'body' | 'title'>) => Promise<import("./contracts.js").SessionPins>;
    isToolHost: (directory: string) => Promise<boolean | null>;
};
export {};

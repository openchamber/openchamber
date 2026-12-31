import { z } from 'zod';
import type { JsonObject } from '../event-stream/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { Delegations } from './delegations.js';
import type { NodeLiveStatus, NodeProjectEntry, NodeReach } from './host.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import { type StreamAnswer, type StreamRequest } from './transport.js';
export type WorkTarget = {
    kind: 'local';
} | {
    kind: 'node';
    node: string;
} | {
    kind: 'auto';
};
export type ResolvedTarget = {
    kind: 'local';
} | {
    kind: 'node';
    nodeId: string;
    name: string;
    chosenBy: 'caller' | 'auto';
};
export declare const parseWorkTarget: (value: ControlInput['target']) => WorkTarget | null;
declare const forwardedCreateSchema: z.ZodObject<{
    prompt: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    model: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    agent: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    variant: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    worktree: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    branch: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    startRef: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    existingBranch: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    setUpstream: z.ZodCatch<z.ZodOptional<z.ZodBoolean>>;
    pullRequest: z.ZodCatch<z.ZodOptional<z.ZodNumber>>;
    goal: z.ZodCatch<z.ZodOptional<z.ZodBoolean>>;
    goalTokenBudget: z.ZodCatch<z.ZodOptional<z.ZodNumber>>;
}, z.core.$strip>;
type MachineCreateInput = z.infer<typeof forwardedCreateSchema> & {
    directory: string;
    requireSlot?: true;
    remoteOwner?: {
        sessionId: string;
        ownWork?: false;
        returnResult?: false;
        chosenByAuto?: true;
        authority?: string;
        teamRules?: string;
    };
};
export declare const RESULT_PENDING_NOTE = "The session runs on that machine in the background. Its answer will be delivered to you automatically as a message when its turn ends, and you will continue from there; every later answer of it comes the same way until it is archived. Do not poll, sleep, or call session.messages to wait for it; carry on with other work or end your turn.";
export declare const RESULT_NOT_SCHEDULED: {
    readonly status: 'not-scheduled';
    readonly note: 'The machine did not dispatch the prompt, so no answer is scheduled for this request.';
};
interface DelegationHost {
    known(): Promise<NodeRecord[]>;
    liveOf(nodeId: string): {
        reach: NodeReach;
        route: NodeRoute['kind'] | null;
        status: NodeLiveStatus | null;
        projects: NodeProjectEntry[] | null;
    };
    request(nodeId: string, request: StreamRequest): Promise<StreamAnswer>;
    want(nodeId: string): void;
}
export declare class MachineCallError extends OpenChamberControlError {
    readonly transportFailure: boolean;
    constructor(message: string, statusCode: number, code: string | null, transportFailure?: boolean);
}
export declare const agentsOff: (node: Pick<NodeRecord, 'name'>) => MachineCallError;
export declare function createDelegation({ host, delegations, readIdentity, holderOf, isHubSession, drain }: {
    host: DelegationHost;
    delegations: Delegations;
    readIdentity: (directory: string) => Promise<string | null>;
    holderOf: (sessionId: string) => string | null;
    isHubSession: (sessionId: string) => Promise<boolean>;
    drain: (nodeId: string) => void;
}): {
    control: (nodeId: string, action: string, input: ControlInput | MachineCreateInput, timeoutMs?: number) => Promise<JsonObject>;
    callJson: (nodeId: string, request: {
        method: string;
        path: string;
        body?: object;
        timeoutMs: number;
    }) => Promise<import("../shared/json-values.js").JsonValue>;
    resolveNodeForAgents: (reference: string) => Promise<{
        id: string;
        name: string;
        serverId: string;
        fileKey?: {
            kty: "EC";
            crv: "P-256";
            x: string;
            y: string;
        } | undefined;
        source: string;
        routes: ({
            kind: "direct";
            url: string;
            headers?: Record<string, string> | undefined;
        } | {
            kind: "ssh";
            destination: string;
            port: number;
            command?: string | undefined;
        } | {
            kind: "forward";
            hostId: string;
        } | {
            kind: "relay";
            relayUrl: string;
            serverId: string;
            hostEncPubJwk: {
                kty: "EC";
                crv: "P-256";
                x: string;
                y: string;
            };
        })[];
        clientId: string;
        auto: boolean;
        agents: boolean;
        satellite: unknown[];
        addedAt: string;
        lastSeenAt: string | null;
        last: {
            version: string;
            platform: string;
            capabilities: string[];
            icon?: "apple" | "cloud" | "container" | "cpu" | "docker" | "globe" | "laptop" | "linux" | "mini" | "monitor" | "raspberry-pi" | "server" | "terminal" | "tower" | "windows" | undefined;
        } | null;
        windows?: {
            hostId: string;
            url: string;
            apiUrl?: string | undefined;
            relay?: Record<string, z.JSONType> | undefined;
            ssh?: Record<string, z.JSONType> | undefined;
        }[] | undefined;
        hubLink?: "needs_update" | undefined;
        extensionChatPermissions?: Record<string, {
            storageId: string;
            allowed: boolean;
        }> | undefined;
        removal?: "pending" | undefined;
    }>;
    projectsOf: (nodeId: string) => Promise<{
        directory: string;
        name: string;
        identity: string | null;
        defaultBranch: string | null;
        worktrees: {
            directory: string;
            branch: string | null;
        }[];
    }[]>;
    callerIdentity: (directory: string | null) => Promise<string | null>;
    matchingFolders: (projects: readonly NodeProjectEntry[], identity: string) => {
        projectId?: string | undefined;
        directory: string;
        name: string;
        icon?: string | undefined;
        color?: string | undefined;
        identity: string | null;
        identityUnread?: boolean | undefined;
        prefix?: string | undefined;
        worktreesUnread?: boolean | undefined;
        defaultBranch: string | null;
        worktrees: {
            directory: string;
            branch: string | null;
            title?: string | undefined;
            pinnedAt?: number | undefined;
            pinList?: string | undefined;
        }[];
    }[];
    folderOn: (node: NodeRecord, input: ControlInput, contextDirectory: string | null) => Promise<string>;
    start: ({ node, chosenBy, parentSessionId, input, contextDirectory, owned, requireSlot, bindWake }: {
        bindWake?: ((item: string) => void) | undefined;
        node: NodeRecord;
        chosenBy?: 'caller' | 'auto';
        parentSessionId: string | null;
        input: ControlInput;
        contextDirectory: string | null;
        owned: boolean;
        requireSlot?: boolean;
    }) => Promise<{
        sessionId: string;
        promptDispatched?: boolean | undefined;
        directory: string;
        workDirectory: string;
        target: {
            kind: 'node';
            nodeId: string;
            name: string;
            chosenBy: 'caller' | 'auto';
        };
    } | {
        sessionId: string;
        promptDispatched?: boolean | undefined;
        directory: string;
        workDirectory: string;
        target: {
            kind: 'node';
            nodeId: string;
            name: string;
            chosenBy: 'caller' | 'auto';
        };
        resultDelivery: {
            readonly status: 'not-scheduled';
            readonly note: 'The machine did not dispatch the prompt, so no answer is scheduled for this request.';
        };
    } | {
        sessionId: string;
        promptDispatched?: boolean | undefined;
        directory: string;
        workDirectory: string;
        target: {
            kind: 'node';
            nodeId: string;
            name: string;
            chosenBy: 'caller' | 'auto';
        };
        resultDelivery: {
            status: string;
            note: string;
        };
    }>;
};
export type Delegation = ReturnType<typeof createDelegation>;
export {};

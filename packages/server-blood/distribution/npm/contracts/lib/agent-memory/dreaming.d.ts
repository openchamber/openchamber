import { z } from 'zod';
import type { MemoryChangedEvent, MemoryEntry } from './contracts.js';
import type { AgentMemoryRuntime } from './runtime.js';
import type { MemoryIndexMeasurement } from '../session-knowledge/contracts.js';
import type { createHiddenSessionRegistry } from '../opencode/hidden-sessions.js';
import type { createChatsScope } from '../scheduled-tasks/chats-scope.js';
import type { SyncStatusSnapshot } from '../account-sync/status.js';
interface DreamProject {
    id?: unknown;
    path?: unknown;
    defaultModel?: unknown;
    defaultAgent?: unknown;
    defaultVariant?: unknown;
}
interface DreamSettings {
    projects?: unknown;
    activeProjectId?: unknown;
    agentMemoryDreamingModel?: unknown;
    agentMemoryDreamingVariant?: unknown;
    agentMemoryToolEnabled?: unknown;
    agentMemoryDreamingEnabled?: unknown;
    defaultModel?: unknown;
    defaultAgent?: unknown;
    defaultVariant?: unknown;
    chatsDefaultModel?: unknown;
    chatsDefaultAgent?: unknown;
    chatsDefaultVariant?: unknown;
}
interface DreamModel {
    providerID: string;
    id: string;
    variant?: string;
}
interface DreamDependencies {
    agentMemoryRuntime: AgentMemoryRuntime;
    readSettings: () => Promise<DreamSettings | null>;
    resolveProjectId: (directory: string) => Promise<string>;
    measureIndex: (entries: {
        global: MemoryEntry[];
        project: MemoryEntry[];
    }) => MemoryIndexMeasurement;
    hiddenSessions: Pick<ReturnType<typeof createHiddenSessionRegistry>, 'has' | 'add'>;
    chatsScope?: Pick<ReturnType<typeof createChatsScope>, 'id' | 'root'> | null;
    buildOpenCodeUrl: (pathname: string, directory: string) => string | URL;
    getOpenCodeAuthHeaders: () => DreamRequestHeaders;
    emitMemoryChanged?: (event: MemoryChangedEvent) => void;
    isDirectoryTrusted?: (directory: string) => boolean | Promise<boolean>;
    resolveSessionDefaults: (input: {
        settings: DreamSettings | null;
        project: DreamProject;
    }) => {
        providerID: string | null;
        modelID: string | null;
        variant?: string | null;
    };
    isAutoModel?: (model: {
        providerID: string;
        modelID: string;
    }) => boolean;
    memorySyncReady?: () => boolean;
    fetchImpl?: typeof fetch;
    now?: () => number;
    setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
    passTimeoutMs?: number;
    pollIntervalMs?: number;
    requestTimeoutMs?: number;
    log?: (message: string) => void;
}
export interface DreamSessionRequest {
    agent?: string;
    title: string;
    location: {
        directory: string;
    };
    metadata: {
        hidden: boolean;
        openchamber: {
            kind: string;
            expires?: number;
        };
    };
    permissions: typeof DREAM_PERMISSIONS;
    model?: DreamModel;
}
interface DreamRequestOptions {
    directory?: string;
    body?: DreamSessionRequest | {
        text: string;
    };
    signal?: AbortSignal;
}
interface DreamRequestHeaders {
    [name: string]: string;
}
export declare const dreamRequest: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, requestTimeoutMs }: Pick<DreamDependencies, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'fetchImpl' | 'requestTimeoutMs'>) => (method: string, pathname: string, { directory, body, signal }?: DreamRequestOptions) => Promise<unknown>;
declare const DREAM_PERMISSIONS: {
    action: string;
    resource: string;
    effect: string;
}[];
export declare const buildDreamPrompt: ({ directory, global, project, index }: {
    directory: string;
    global: MemoryEntry[] | null | undefined;
    project: MemoryEntry[] | null | undefined;
    index: MemoryIndexMeasurement;
}) => string;
export declare const messagesSchema: z.ZodPipe<z.ZodObject<{
    data: z.ZodArray<z.ZodUnknown>;
}, z.core.$strip>, z.ZodTransform<({
    type: "assistant";
    finish?: string | undefined;
    error?: {
        message: string;
    } | undefined;
    content: {
        type: string;
        text?: string | undefined;
    }[];
} | {
    type: "idle";
    outcome?: string | undefined;
    error?: {
        message: string;
    } | undefined;
})[], {
    data: unknown[];
}>>;
export declare const createdSessionSchema: z.ZodUnion<readonly [z.ZodPipe<z.ZodObject<{
    data: z.ZodObject<{
        id: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodTransform<string, {
    data: {
        id: string;
    };
}>>, z.ZodPipe<z.ZodObject<{
    id: z.ZodString;
}, z.core.$strip>, z.ZodTransform<string, {
    id: string;
}>>]>;
export declare const readTurnFailure: (messages: z.infer<typeof messagesSchema>) => string | null;
export declare const diffDream: (before: MemoryEntry[], after: MemoryEntry[]) => {
    deleted: number;
    rewritten: number;
};
export declare const isMemorySyncReconciled: (status: SyncStatusSnapshot | null) => boolean;
export declare const createMemoryDreaming: (deps: DreamDependencies) => {
    start(): void;
    stop(): void;
    check: () => Promise<void>;
};
export {};

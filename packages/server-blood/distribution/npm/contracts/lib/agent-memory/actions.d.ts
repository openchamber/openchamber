import type { AgentMemoryRuntime } from './runtime.js';
import type { MemoryChangedEvent, MemoryEntry, MemoryScope, MemoryWriteInput } from './contracts.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
interface MemoryActionInput extends MemoryWriteInput {
    scope?: unknown;
    memoryId?: unknown;
}
interface MemoryActionDependencies {
    agentMemoryRuntime: AgentMemoryRuntime;
    createError: (message: string, status: number) => Error;
    onMemoryChanged?: (event: MemoryChangedEvent) => void;
    resolveProjectId: (directory: string) => Promise<string>;
    isAgentMemoryEnabled?: () => boolean | Promise<boolean>;
}
declare const toSummary: (entry: MemoryEntry, scope: MemoryScope) => {
    memoryId: string;
    title: string;
    type: import("./contracts.js").MemoryType;
    scope: MemoryScope;
};
export type MemorySummary = ReturnType<typeof toSummary>;
export interface MemoryListResult {
    memories: MemorySummary[];
    globalUnavailable?: true;
    projectUnavailable?: true;
}
export interface MemorySaveResult {
    saved: true;
    memory: MemorySummary;
    replaced: boolean;
    related: MemorySummary[] | undefined;
    relatedNote: string | undefined;
    warning?: string;
}
export declare const createAgentMemoryActions: (dependencies: MemoryActionDependencies) => {
    execute: (action: string, input?: MemoryActionInput, contextDirectory?: ControlInput['directory'], sessionId?: string) => Promise<MemoryListResult | MemorySaveResult | {
        memory: {
            memoryId: string;
            title: string;
            type: import("./contracts.js").MemoryType;
            scope: MemoryScope;
            body: string;
        };
    } | {
        deleted: boolean;
        memoryId: string;
    }>;
};
export {};

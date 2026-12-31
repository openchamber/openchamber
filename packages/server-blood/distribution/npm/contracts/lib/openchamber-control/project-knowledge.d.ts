import type { createProjectContextRuntime } from '../project-context/runtime.js';
import type { PublicPlan, ProjectTodo } from '../project-context/contracts.js';
import type { ControlInput } from './contracts.js';
type KnowledgeRuntime = ReturnType<typeof createProjectContextRuntime>;
export type PlanEntry = Pick<PublicPlan, 'id' | 'title' | 'source' | 'createdAt' | 'progress' | 'session'> & {
    path: string;
};
export interface KnowledgeDependencies {
    projectContextRuntime: KnowledgeRuntime | null;
    resolveProjectContextId: ((directory: string) => Promise<string | null>) | null;
    isEnabled: () => Promise<boolean>;
    resolveDirectory: (input: {
        projectId: string;
    }) => Promise<string>;
    showPlan: ((input: {
        projectId: string;
        planId: string;
        title: string;
        directory: string;
        sessionId: string | null;
    }) => number) | null;
}
export declare const createProjectKnowledgeActions: ({ projectContextRuntime: runtime, resolveProjectContextId, isEnabled, resolveDirectory, showPlan }: KnowledgeDependencies) => {
    execute: (action: string, input: ControlInput, contextDirectory?: ControlInput['directory'], contextSessionId?: string | null) => Promise<{
        projectId: string;
        notes: import("../project-context/contracts.js").ProjectNote[];
        todos: ProjectTodo[];
        plans: (PlanEntry | null)[];
        sharedPlansError: string | undefined;
    } | {
        projectId: string;
        note: import("../project-context/contracts.js").ProjectNote & import("../project-context/contracts.js").PlanLinks;
    } | {
        projectId: string;
        todo: ProjectTodo | undefined;
    } | {
        projectId: string;
        plan: PlanEntry;
    } | {
        projectId: string;
        deleted: boolean;
    } | {
        projectId: string;
        planId: string;
        shown: boolean;
    }>;
};
export {};

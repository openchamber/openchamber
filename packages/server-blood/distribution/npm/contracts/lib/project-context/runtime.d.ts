import type { PlanInput, PlanLinks, ProjectContext, ProjectContextDependencies, ProjectNote, ProjectTodo, PublicPlan, ReadPlan, StorageSwitch, StoredPlan, TodoInput, NoteInput } from './contracts.js';
export declare const withProjectContextUserOrigin: (run: () => void) => void;
export declare const createProjectContextRuntime: (deps: ProjectContextDependencies) => {
    readPersonalEntries: (projectId: string, kind: "notes" | "todos") => Promise<ProjectNote[] | ProjectTodo[] | null>;
    listPersonalPlans: (projectId: string) => Promise<{
        plan: StoredPlan;
        stamp: string | null;
    }[]>;
    readPersonalPlan: (projectId: string, id: string) => Promise<{
        plan: StoredPlan;
        raw: string;
    } | null>;
    importPersonalEntry: (projectId: string, kind: "notes" | "todos", id: string, value: (ProjectNote | ProjectTodo) | null, matches: (entry: (ProjectNote | ProjectTodo) | null) => boolean, targetStillMatches: () => boolean) => Promise<"applied" | "changed" | "invalid" | "missing-dependency" | "unavailable">;
    importPersonalPlan: (projectId: string, id: string, value: {
        plan: StoredPlan;
        raw: string;
    } | null, matches: (entry: {
        plan: StoredPlan;
        raw: string;
    } | null) => boolean, targetStillMatches: () => boolean) => Promise<"applied" | "changed" | "invalid" | "missing-dependency" | "unavailable">;
    projectsDirPath: string;
    subscribe: (listener: (hint?: {
        origin: 'user';
    }) => void) => () => void;
    readContext: (projectId: string) => Promise<ProjectContext>;
    adoptProjectContext: (sourceKey: string, targetKey: string, projectId: string) => Promise<void>;
    switchNotesTodosStorage: (projectId: string, { enabled, file, commit }: StorageSwitch) => Promise<void>;
    setPlanSession: (projectId: string, planId: string, value: {
        sessionId?: unknown;
    }) => Promise<{
        plan: PublicPlan | null;
        context: ProjectContext;
    } | null>;
    saveTodos: (projectId: string, todos: TodoInput[], { store }?: {
        store?: unknown;
    }) => Promise<{
        notes: ProjectNote[];
        version: number;
        plans: StoredPlan[];
        planSessions: import("./contracts.js").PlanSessions;
        notesTodosStore: string;
        todos: ProjectTodo[];
    }>;
    createTodo: (projectId: string, value: TodoInput) => Promise<{
        todo: {
            id: string;
            text: string;
            completed: boolean;
            createdAt: number;
        } & PlanLinks;
        context: {
            notes: ProjectNote[];
            version: number;
            plans: StoredPlan[];
            planSessions: import("./contracts.js").PlanSessions;
            notesTodosStore: string;
            todos: ProjectTodo[];
        };
    }>;
    updateTodo: (projectId: string, todoId: string, patch: TodoInput) => Promise<{
        notes: ProjectNote[];
        version: number;
        plans: StoredPlan[];
        planSessions: import("./contracts.js").PlanSessions;
        notesTodosStore: string;
        todos: ProjectTodo[];
    }>;
    deleteTodo: (projectId: string, todoId: string) => Promise<{
        notes: ProjectNote[];
        version: number;
        plans: StoredPlan[];
        planSessions: import("./contracts.js").PlanSessions;
        notesTodosStore: string;
        todos: ProjectTodo[];
    }>;
    createNote: (projectId: string, value: NoteInput) => Promise<{
        note: ProjectNote & PlanLinks;
        context: {
            todos: ProjectTodo[];
            version: number;
            plans: StoredPlan[];
            planSessions: import("./contracts.js").PlanSessions;
            notesTodosStore: string;
            notes: ProjectNote[];
        };
    }>;
    updateNote: (projectId: string, noteId: string, patch: NoteInput, options?: {
        expectedBody?: unknown;
    }) => Promise<{
        note: {
            planId?: string;
            id: string;
            body: string;
            createdAt: number;
            updatedAt: number;
            source: import("./contracts.js").NoteSource;
            pinned: boolean;
            origin?: import("./contracts.js").NoteOrigin;
        } & PlanLinks;
        context: {
            todos: ProjectTodo[];
            version: number;
            plans: StoredPlan[];
            planSessions: import("./contracts.js").PlanSessions;
            notesTodosStore: string;
            notes: ProjectNote[];
        };
    } | null>;
    deleteNote: (projectId: string, noteId: string) => Promise<{
        deleted: boolean;
        context: {
            notes: ProjectNote[];
            todos: ProjectTodo[];
            version: number;
            plans: StoredPlan[];
            planSessions: import("./contracts.js").PlanSessions;
            notesTodosStore: string;
        };
    }>;
    readPlan: (projectId: string, planId: string) => Promise<ReadPlan | null>;
    updatePlan: (projectId: string, planId: string, value: PlanInput, options?: {
        expectedRaw?: unknown;
    }) => Promise<{
        plan: PublicPlan;
        context: ProjectContext;
        title: string;
        body: string;
        raw: string;
    } | null>;
    createPlan: (projectId: string, value: PlanInput) => Promise<{
        plan: PublicPlan;
        context: ProjectContext;
    }>;
    setPlanPinned: (projectId: string, planId: string, pinned: boolean) => Promise<{
        plan: PublicPlan;
        context: ProjectContext;
    } | null>;
    deletePlan: (projectId: string, planId: string) => Promise<{
        deleted: boolean;
        context: ProjectContext;
    }>;
    sharePlan: (projectId: string, planId: string) => Promise<{
        plan: PublicPlan | undefined;
        context: ProjectContext;
    } | null>;
    unsharePlan: (projectId: string, planId: string) => Promise<{
        plan: PublicPlan;
        context: ProjectContext;
    } | null>;
    contextPathFor: (projectId: string) => string;
    plansDirFor: (projectId: string) => string;
};

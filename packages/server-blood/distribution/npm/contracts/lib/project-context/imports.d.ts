import type { ProjectContextDependencies, ProjectNote, ProjectTodo, StoredContext, StoredPlan } from './contracts.js';
type PersonalPlan = {
    plan: StoredPlan;
    raw: string;
};
type ContextEntry = ProjectNote | ProjectTodo;
type ContextKind = 'notes' | 'todos';
type ImportResult = 'changed' | 'applied' | 'unavailable' | 'invalid' | 'missing-dependency';
type Condition<Entry> = (entry: Entry | null) => boolean;
type Dependencies = {
    fsPromises: ProjectContextDependencies['fsPromises'];
    readLocalContext(projectId: string): Promise<StoredContext>;
    notesTodosFileFor(projectId: string): Promise<string | null | undefined>;
    plansDirFor(projectId: string): string;
    withWriteLock<T>(projectId: string, run: () => Promise<T>): Promise<T>;
    withContextLock<T>(projectId: string, run: () => Promise<T>): Promise<T>;
    writePersonalContext(projectId: string, context: StoredContext): Promise<void>;
    planExists(projectId: string, context: StoredContext, planId: string): Promise<boolean>;
    assertTodoGraph(previous: ProjectTodo[], next: ProjectTodo[]): void;
};
export declare const createContextImports: (deps: Dependencies) => {
    readPersonalEntries: (projectId: string, kind: ContextKind) => Promise<ProjectNote[] | ProjectTodo[] | null>;
    listPersonalPlans: (projectId: string) => Promise<{
        plan: StoredPlan;
        stamp: string | null;
    }[]>;
    readPersonalPlan: (projectId: string, id: string) => Promise<PersonalPlan | null>;
    importPersonalEntry: (projectId: string, kind: ContextKind, id: string, value: ContextEntry | null, matches: Condition<ContextEntry>, targetStillMatches: () => boolean) => Promise<ImportResult>;
    importPersonalPlan: (projectId: string, id: string, value: PersonalPlan | null, matches: Condition<PersonalPlan>, targetStillMatches: () => boolean) => Promise<ImportResult>;
};
export {};

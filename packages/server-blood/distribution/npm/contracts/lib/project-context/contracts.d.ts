import type fs from 'node:fs/promises';
import type path from 'node:path';
import type { PlanProgress } from './plan-progress.js';
export declare const PROJECT_CONTEXT_VERSION = 2;
export declare const PROJECT_NOTE_BODY_MAX_LENGTH = 3000;
export declare const PROJECT_NOTE_MAX_ITEMS = 200;
export declare const PROJECT_TODO_TEXT_MAX_LENGTH = 1000;
export declare const PROJECT_PLAN_TITLE_MAX_LENGTH = 160;
export declare const PROJECT_PLAN_BODY_MAX_LENGTH = 200000;
export declare const PROJECT_TODO_MAX_ITEMS = 500;
export declare const PROJECT_PLAN_MAX_ITEMS = 500;
export declare const NOTES_TODOS_STORE_LOCAL = "local";
export declare const NOTES_TODOS_STORE_REPOSITORY = "repository";
export declare const MALFORMED_NOTES_TODOS_FILE = "MALFORMED_NOTES_TODOS_FILE";
export declare const PROJECT_ID_PATTERN: RegExp;
export declare const PLAN_FILE_PATTERN: RegExp;
export declare const isContextInput: (value: unknown) => value is StoredContextInput;
export declare const isNoteInput: (value: unknown) => value is StoredNoteInput;
export declare const isTodoInput: (value: unknown) => value is TodoInput;
export declare const isPlanInput: (value: unknown) => value is StoredPlanInput;
export declare const isOriginInput: (value: unknown) => value is NoteOriginInput;
export declare const isSessionInput: (value: unknown) => value is PlanSessionInput;
export declare const isSessionMapInput: (value: unknown) => value is object;
export declare const isText: (value: unknown) => value is string;
export declare const isBoolean: (value: unknown) => value is boolean;
export declare const isTimestamp: (value: unknown) => value is number;
export declare const hasErrorCode: (cause: unknown) => cause is {
    code: unknown;
};
export declare const isNoteSource: (value: unknown) => value is NoteSource;
export type NoteSource = 'manual' | 'selection' | 'agent';
export interface NoteOrigin {
    sessionId: string;
    messageId?: string;
}
export interface PlanLinks {
    planId?: string;
    dependsOn?: string[];
}
export interface ProjectNote extends Pick<PlanLinks, 'planId'> {
    id: string;
    body: string;
    createdAt: number;
    updatedAt: number;
    source: NoteSource;
    pinned: boolean;
    origin?: NoteOrigin;
}
export interface ProjectTodo extends PlanLinks {
    id: string;
    text: string;
    completed: boolean;
    createdAt: number;
}
export interface StoredPlan {
    id: string;
    file: string;
    title: string;
    createdAt: number;
    updatedAt?: number;
    pinned: boolean;
    shared?: boolean;
}
export interface PlanSession {
    sessionId: string;
    linkedAt: number;
}
export type PlanSessions = Record<string, PlanSession>;
export interface NotesTodos {
    notes: ProjectNote[];
    todos: ProjectTodo[];
}
export interface StoredContext extends NotesTodos {
    version: number;
    plans: StoredPlan[];
    planSessions: PlanSessions;
}
export interface PublicPlan extends Omit<StoredPlan, 'shared'> {
    source: 'shared' | 'personal';
    progress?: PlanProgress;
    session?: PlanSession;
}
export interface ProjectContext extends NotesTodos {
    version: number;
    plans: PublicPlan[];
    notesTodosStore: string;
    sharedPlansDir: string | null;
    sharedPlansError?: string | undefined;
}
export type SharedPlansListing = {
    dir: string | null;
    plans: PublicPlan[];
    error?: string | undefined;
};
export declare const sharedPlansUnavailable: (error: Error) => SharedPlansListing;
export interface ReadPlan {
    id: string;
    file: string;
    path: string;
    createdAt: number;
    title: string;
    body: string;
    raw: string;
    source: 'shared' | 'personal';
}
export interface TodoInput {
    id?: unknown;
    text?: unknown;
    completed?: unknown;
    createdAt?: unknown;
    planId?: unknown;
    dependsOn?: unknown;
}
export interface NoteInput {
    body?: unknown;
    source?: unknown;
    origin?: unknown;
    pinned?: unknown;
    planId?: unknown;
}
export interface PlanInput {
    title?: unknown;
    body?: unknown;
    raw?: unknown;
}
export interface StoredNoteInput extends NoteInput {
    id?: unknown;
    createdAt?: unknown;
    updatedAt?: unknown;
}
export interface StoredPlanInput {
    id?: unknown;
    file?: unknown;
    path?: unknown;
    title?: unknown;
    createdAt?: unknown;
    updatedAt?: unknown;
    pinned?: unknown;
    shared?: unknown;
}
export interface StoredContextInput {
    version?: unknown;
    notes?: unknown;
    todos?: unknown;
    plans?: unknown;
    planSessions?: unknown;
    projectNotes?: unknown;
    projectTodos?: unknown;
    projectPlanFiles?: unknown;
}
export interface NoteOriginInput {
    sessionId?: unknown;
    messageId?: unknown;
}
export interface PlanSessionInput {
    sessionId?: unknown;
    linkedAt?: unknown;
}
export interface StorageSwitch {
    enabled: boolean;
    file: string | null;
    commit: () => Promise<void>;
}
export interface ProjectContextDependencies {
    fsPromises: Pick<typeof fs, 'readFile' | 'writeFile' | 'mkdir' | 'rename' | 'rm' | 'readdir' | 'stat' | 'access' | 'copyFile' | 'open' | 'lstat' | 'realpath' | 'readlink' | 'chmod'>;
    path: Pick<typeof path, 'join' | 'dirname' | 'basename'>;
    projectsDirPath: string;
    createId?: () => string;
    resolveSharedPlansDir?: (projectId: string) => Promise<string | null>;
    resolveNotesTodosFile?: (projectId: string) => Promise<string | null>;
    onChanged?: ((projectId: string) => void) | undefined;
    storageIdOf?: (projectId: string) => string;
    isStorageShared?: (projectId: string) => boolean;
}

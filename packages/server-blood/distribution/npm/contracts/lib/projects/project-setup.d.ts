import { z } from 'zod';
import type { JsonObject } from '../magic-prompts/runtime.js';
import type { ActionPlatform, DraftStarter, PersonalProjectSetup, ProjectAction, SharedProjectConfig, SharedProjectDocument, SharedProjectRead, StoredProjectSetupPatch } from './contracts.js';
export declare const sanitizeSetupCommands: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => string[];
export declare const actionPlatformOf: (platform: NodeJS.Platform) => ActionPlatform | undefined;
export declare const isActionForPlatform: (action: Pick<ProjectAction, 'platforms'>, platform: ActionPlatform | undefined) => boolean;
export declare const sanitizeProjectActions: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => ProjectAction[];
export declare const sanitizeDraftStarters: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => DraftStarter[];
export declare const projectSetupViewOf: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => PersonalProjectSetup;
export declare const projectSetupPatchToStored: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => StoredProjectSetupPatch;
export declare const SHARED_CONFIG_RELATIVE_PATH = ".openchamber/project.json";
export declare const DEFAULT_PLANS_DIR = ".openchamber/plans";
export declare const NOTES_TODOS_RELATIVE_PATH = ".openchamber/notes-todos.json";
export declare const SHARED_SETUP_KEYS: readonly string[];
export declare const defineOwnEntry: <Value>(target: SharedProjectDocument, key: string, value: Value) => void;
export declare const normalizePlansDir: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => string | null;
export declare const parseSharedProjectConfig: (raw: string) => Exclude<SharedProjectRead<JsonObject>, {
    status: 'missing';
}>;
export declare const sharedPlansDirOf: (shared: SharedProjectRead<JsonObject>) => string;
export declare const sharedTrustHashOf: (shared: SharedProjectConfig) => string | null;
export declare const mergeProjectSetup: (personal: PersonalProjectSetup, sharedRead: SharedProjectRead) => {
    trust: {
        hash: string | null;
        trusted: boolean;
    };
    setupWorktree: string[];
    setupWorktreeWait: boolean;
    teardownWorktree: string[];
    projectActions: (ProjectAction & {
        source: "personal" | "shared";
    })[];
    projectActionsPrimaryId: string | null;
    draftStarters: (DraftStarter & {
        source: "personal" | "shared";
    })[];
    shared: SharedProjectConfig & {
        status: SharedProjectRead['status'];
        path: string;
        reason?: string;
    };
    personal: PersonalProjectSetup;
};
export declare const isSharedProjectConfigEmpty: (config: SharedProjectConfig, document?: SharedProjectDocument) => boolean;
export declare const serializeSharedProjectConfig: (config: SharedProjectConfig, document?: SharedProjectDocument) => string;
export declare const applySharedProjectSetupPatch: (current: SharedProjectConfig, patchInput: SharedProjectDocument) => {
    setupWorktree: string[];
    setupWorktreeWait: boolean | null;
    teardownWorktree: string[];
    projectActions: ProjectAction[];
    draftStarters: DraftStarter[];
    plansDir: string | null;
};
export declare const EMPTY_SHARED_PROJECT_CONFIG: Readonly<SharedProjectConfig>;
export declare const isProjectSetupValidationError: (cause: unknown) => boolean;

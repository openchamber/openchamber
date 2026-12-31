import type { promises as fsPromises } from 'node:fs';
import type { PlatformPath } from 'node:path';
import type { JsonObject, JsonValue } from '../magic-prompts/runtime.js';
import type { StorageSwitch } from '../project-context/contracts.js';
import { type DiscoveredLoop } from '../scheduled-tasks/loops.js';
import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskWriteOptions, ScheduledWorktreeCleanup, SharedProjectDocument, SharedProjectRead } from './contracts.js';
export interface ProjectConfigDependencies {
    fsPromises: Pick<typeof fsPromises, 'lstat' | 'mkdir' | 'open' | 'readFile' | 'readdir' | 'realpath' | 'rename' | 'rm' | 'rmdir' | 'stat' | 'unlink' | 'writeFile'>;
    path: PlatformPath;
    projectsDirPath: string;
    createTaskID?: () => string;
    switchNotesTodosStorage?: (projectID: string, change: StorageSwitch) => Promise<void>;
    storageIdOf?: (projectID: string) => string;
}
type CleanupInput = Omit<ScheduledWorktreeCleanup, 'projectID'>;
type SharedEntryMutation = (stored: JsonValue | undefined) => JsonValue | undefined;
export declare const createProjectConfigRuntime: (deps: ProjectConfigDependencies) => {
    configureTaskSyncDevice: (id: string | null, previousIds?: string[]) => void;
    ownsScheduledTask: (task: ScheduledTask) => boolean;
    listSyncTasks: (project: string) => Promise<ScheduledTask[]>;
    importScheduledTask: (project: string, id: string, definition: {
        input: ScheduledTaskInput;
        runsOn: string | null;
        enabled: boolean;
    } | null, matches: (task: ScheduledTask | null) => boolean, canonical: (task: ScheduledTask) => boolean, targetStillMatches: () => boolean) => Promise<"applied" | "changed" | "invalid" | "unavailable">;
    subscribeTasks: (listener: (hint?: {
        origin: 'user';
    } | undefined) => void) => () => void;
    readProjectSetup: (projectID: string | undefined) => Promise<{
        trust: {
            hash: string | null;
            trusted: boolean;
        };
        setupWorktree: string[];
        setupWorktreeWait: boolean;
        teardownWorktree: string[];
        projectActions: (import("./contracts.js").ProjectAction & {
            source: "personal" | "shared";
        })[];
        projectActionsPrimaryId: string | null;
        draftStarters: (import("./contracts.js").DraftStarter & {
            source: "personal" | "shared";
        })[];
        shared: import("./contracts.js").SharedProjectConfig & {
            status: SharedProjectRead['status'];
            path: string;
            reason?: string;
        };
        personal: import("./contracts.js").PersonalProjectSetup;
    }>;
    updateProjectSetup: (projectID: string | undefined, patch: SharedProjectDocument) => Promise<{
        trust: {
            hash: string | null;
            trusted: boolean;
        };
        setupWorktree: string[];
        setupWorktreeWait: boolean;
        teardownWorktree: string[];
        projectActions: (import("./contracts.js").ProjectAction & {
            source: "personal" | "shared";
        })[];
        projectActionsPrimaryId: string | null;
        draftStarters: (import("./contracts.js").DraftStarter & {
            source: "personal" | "shared";
        })[];
        shared: import("./contracts.js").SharedProjectConfig & {
            status: SharedProjectRead['status'];
            path: string;
            reason?: string;
        };
        personal: import("./contracts.js").PersonalProjectSetup;
    }>;
    updateSharedProjectSetup: (projectID: string | undefined, patch: SharedProjectDocument) => Promise<{
        trust: {
            hash: string | null;
            trusted: boolean;
        };
        setupWorktree: string[];
        setupWorktreeWait: boolean;
        teardownWorktree: string[];
        projectActions: (import("./contracts.js").ProjectAction & {
            source: "personal" | "shared";
        })[];
        projectActionsPrimaryId: string | null;
        draftStarters: (import("./contracts.js").DraftStarter & {
            source: "personal" | "shared";
        })[];
        shared: import("./contracts.js").SharedProjectConfig & {
            status: SharedProjectRead['status'];
            path: string;
            reason?: string;
        };
        personal: import("./contracts.js").PersonalProjectSetup;
    }>;
    readSharedProjectFile: (projectPath: string) => Promise<SharedProjectRead<JsonObject>>;
    updateSharedProjectEntry: (projectID: string, projectPath: string, key: string, mutate: SharedEntryMutation) => Promise<JsonValue | undefined>;
    resolveSharedPlansDir: (projectID: string) => Promise<string | null>;
    resolveNotesTodosFile: (projectID: string) => Promise<string | null>;
    listScheduledTasks: (projectID: string) => Promise<ScheduledTask[]>;
    upsertScheduledTask: (projectID: string, taskInput: ScheduledTaskInput, options?: ScheduledTaskWriteOptions) => Promise<{
        task: ScheduledTask;
        tasks: ScheduledTask[];
        created: boolean;
    }>;
    deleteScheduledTask: (projectID: string, taskID: string, options?: ScheduledTaskWriteOptions) => Promise<{
        deleted: boolean;
        tasks: ScheduledTask[];
    }>;
    updateScheduledTaskState: (projectID: string, taskID: string, patch: import("./contracts.js").ScheduledTaskStatePatch, resolvePatch?: (task: ScheduledTask) => import("./contracts.js").ScheduledTaskStatePatch) => Promise<import("./contracts.js").ScheduledTaskStateResult>;
    updateScheduledTaskStateIf: (projectID: string, taskID: string, predicate: (task: ScheduledTask) => boolean, patch: import("./contracts.js").ScheduledTaskStatePatch, options?: {
        consumeOnce?: (task: ScheduledTask) => boolean;
        resolvePatch?: (task: ScheduledTask) => import("./contracts.js").ScheduledTaskStatePatch;
    }) => Promise<import("./contracts.js").ScheduledTaskStateResult>;
    listScheduledWorktreeCleanups: () => Promise<ScheduledWorktreeCleanup[]>;
    saveScheduledWorktreeCleanup: (projectID: string, value: CleanupInput) => Promise<{
        projectID: string;
        projectDirectory: string;
        worktreeDirectory: string;
        directoryIdentity: string;
        sessionID: string;
        branch: string | null;
        startedAt: number;
        ownerPID: number;
        ownerInstance?: string | undefined;
        phase: "removing" | "waiting";
    }>;
    finishScheduledWorktreeCleanup: (projectID: string, sessionID: string, remove: ((record: ScheduledWorktreeCleanup, resumingRemoval: boolean) => Promise<void>) | null, { signal }?: {
        signal?: AbortSignal;
    }) => Promise<boolean>;
    reconcileLoopTasks: (projectID: string, loops: DiscoveredLoop[]) => Promise<ScheduledTask[]>;
    setLoopApproval: (projectID: string, filePath: string, fingerprint: string | null) => Promise<void>;
    isLoopCheckApproved: (projectID: string, loopFile: string, check: string) => Promise<boolean>;
    resolveProjectConfigPath: (projectID: string | undefined) => string;
    resolveSetupPath: (projectID: string | undefined) => string;
    adoptPersonalSetup: ({ projectID, sourceStorageID, targetStorageID }: {
        projectID: string;
        sourceStorageID: string;
        targetStorageID: string;
    }) => Promise<void>;
    deletedTasks: {
        list: () => Promise<{
            deleted: {
                scope: string;
                id: string;
            }[];
            checkedProjects: string[];
        }>;
        record: (tasks: import("./deleted-task-records.js").DeletedTask[], checkedProjects?: string[]) => Promise<import("./deleted-task-records.js").DeletedTask[]>;
        recordTasks: (projectID: string, tasks: {
            id: string;
            loopFile?: string;
            runsOn?: string;
            syncEnabled?: boolean;
            takenOver?: true;
        }[], change: () => Promise<void>) => Promise<void>;
        saveTask: (projectID: string, id: string, change: () => Promise<void>) => Promise<void>;
        reopen: (projectID: string, task: import("./deleted-task-records.js").DeletedTask) => Promise<boolean>;
        forget: (tasks: import("./deleted-task-records.js").DeletedTask[]) => Promise<void>;
        forgetPresent: (projectID: string, task: import("./deleted-task-records.js").DeletedTask) => Promise<void>;
    };
};
export {};

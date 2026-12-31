import type { resolvePrimaryWorktreeRoot as resolveGitWorktreeRoot } from '../git/service.js';
import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskStore, SessionProject } from '../projects/contracts.js';
import type { createProjectConfigRuntime } from '../projects/project-config.js';
import type { createChatsScope } from './chats-scope.js';
import type { createScheduledTasksRuntime, ScheduledTaskRunResult } from './runtime.js';
interface ScheduledTaskSettings {
    projects?: unknown;
}
type Scheduler = ReturnType<typeof createScheduledTasksRuntime>;
type ProjectConfig = ReturnType<typeof createProjectConfigRuntime>;
export interface ScheduledTaskServiceDependencies {
    readSettingsFromDiskMigrated: () => Promise<ScheduledTaskSettings | null>;
    sanitizeProjects: (projects: ScheduledTaskSettings['projects']) => SessionProject[];
    projectConfigRuntime: Pick<ScheduledTaskStore, 'listScheduledTasks' | 'upsertScheduledTask'> & Pick<ProjectConfig, 'deleteScheduledTask' | 'setLoopApproval' | 'ownsScheduledTask'>;
    scheduledTasksRuntime: Pick<Scheduler, 'syncProject' | 'validateTarget' | 'cancelWaitingPrompt' | 'runNow' | 'getStatus'>;
    chatsScope?: ReturnType<typeof createChatsScope> | null;
    resolvePrimaryWorktreeRoot?: typeof resolveGitWorktreeRoot | null;
    readModelCatalog?: ((directory: string) => Promise<(ModelCatalogEntry | null | undefined)[]>) | null;
}
export type ScheduledTaskSaveHint = {
    origin?: 'user';
    basedOn?: ScheduledTask;
    fromHub?: boolean;
    recheck?: () => Promise<void>;
};
export type ScheduledTaskRunHint = ScheduledTaskSaveHint & {
    restoreArchived?: boolean;
};
interface ModelCatalogEntry {
    providerID?: unknown;
    id?: unknown;
    modelID?: unknown;
}
export interface ScheduledTaskRunResponse {
    task: ScheduledTaskRunResult['task'];
    sessionId: ScheduledTaskRunResult['sessionID'];
    persistError?: string;
    directory?: string;
    skipped?: string;
}
interface ProjectSelector {
    projectId?: SessionProject['id'] | undefined;
    directory?: SessionProject['path'] | undefined;
}
export declare const createScheduledTaskService: (dependencies: ScheduledTaskServiceDependencies) => {
    assertPeerAccess: (projectID: string, taskId: string | null, targetSessionId: ScheduledTaskInput['targetSessionId'], trusted?: ((directory: string) => Promise<boolean>) | null) => Promise<void>;
    listProjects: () => Promise<SessionProject[]>;
    projectOfTask: (taskId: string) => Promise<string>;
    resolveProjectID: ({ projectId, directory }?: ProjectSelector) => Promise<string>;
    resolveExecutionDirectory: (projectID: string | null, targetSessionId: ScheduledTaskInput['targetSessionId'], { tolerateMissingTarget }?: {
        tolerateMissingTarget?: boolean | undefined;
    }) => Promise<string | null>;
    list: (projectID: string | null) => Promise<ScheduledTask[]>;
    upsert: (projectID: string | null, taskInput: ScheduledTaskInput | null | undefined, hint?: ScheduledTaskSaveHint) => Promise<{
        tasks: ScheduledTask[];
        task: ScheduledTask;
        created: boolean;
    }>;
    remove: (projectID: string | null, taskID: string | null, hint?: ScheduledTaskSaveHint) => Promise<ScheduledTask[]>;
    run: (projectID: string | null, taskID: string | null, hint?: ScheduledTaskRunHint) => Promise<ScheduledTaskRunResponse>;
    setEnabled: (projectID: string | null, taskID: string | null, enabled: boolean, caller?: {
        fromHub?: boolean;
        recheck?: () => Promise<void>;
    }) => Promise<ScheduledTask | null>;
    setLoopEnabled: (projectID: string | null, taskID: string | null, enabled: ScheduledTaskInput['enabled'], assertMayWrite?: (loopFile: string) => Promise<void>) => Promise<ScheduledTask | null>;
    removeLoopFile: (projectID: string | null, taskID: string | null) => Promise<ScheduledTask[]>;
    status: () => Promise<{
        hasEnabledScheduledTasks: boolean;
        hasRunningScheduledTasks: boolean;
        enabledScheduledTasksCount: number;
        runningScheduledTasksCount: number;
        queuedScheduledTasksCount: number;
    }>;
    counts: () => Promise<Record<string, number>>;
};
export {};

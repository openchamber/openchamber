import { createSessionGoal } from '../session-goal/create.js';
import { createExistingSessionTasks } from './existing-session.js';
import { readProcessInstance as readProcessInstanceDefault } from './process-instance.js';
import type { ExistingSessionDependencies, ExistingSessionTaskRunEvent } from './existing-session.js';
import type { ScheduledTask, ScheduledTaskStore } from '../projects/contracts.js';
import type { ScheduledWorktreeBridge } from './worktree-bridge.js';
import { readModelCatalog, type resolveSessionDefaults } from './session-defaults.js';
import type { createRoutingRuntime } from '../routing/runtime.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { createPermissionAutoAcceptRuntime } from '../permission-auto-accept/runtime.js';
import { type MayStart } from './start-guard.js';
export interface ScheduledTasksDependencies extends Omit<ExistingSessionDependencies, 'createClient' | 'messageQueueRuntime' | 'projectConfigRuntime'> {
    projectConfigRuntime: ScheduledTaskStore;
    messageQueueRuntime?: ExistingSessionDependencies['messageQueueRuntime'];
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    emitTaskRunEvent?: (event: ExistingSessionTaskRunEvent) => void;
    setSessionAutoAccept?: ReturnType<typeof createPermissionAutoAcceptRuntime>['setSessionMode'] | null;
    sessionKnowledgeRuntime?: {
        sync: (sessionID: string, directory: string, prompt: string) => Promise<boolean>;
    } | null;
    persistSessionGoal?: Parameters<typeof createSessionGoal>[0]['persistSessionGoal'];
    readSessionDefaults?: ((projectID: string, catalog: Awaited<ReturnType<typeof readModelCatalog>>) => Promise<ReturnType<typeof resolveSessionDefaults> | null>) | null;
    resolveAutoSelection?: ReturnType<typeof createRoutingRuntime>['resolveAutoSelection'] | null;
    readSessionMetadata: (sessionID: string, options: {
        signal: AbortSignal;
    }) => Promise<SessionMetadata | null | undefined>;
    readProcessInstance?: typeof readProcessInstanceDefault;
    readWorktreeIdentity?: (directory: string) => Promise<string | null>;
    cleanupPause?: (signal: AbortSignal) => Promise<void>;
    createTaskWorktree?: ScheduledWorktreeBridge['create'];
    removeTaskWorktree?: ScheduledWorktreeBridge['remove'] | null;
    isGitRepository?: ScheduledWorktreeBridge['isGitRepository'] | null;
    isFolderUnreachable?: (directory: string) => Promise<boolean>;
    folderRecheckMs?: number;
    sendRetry?: {
        maxAttempts?: number;
        delayMs?: (attempts: number) => number;
        leaseMs?: number;
    };
    logger?: Pick<Console, 'warn' | 'info'>;
    maxGlobalConcurrency?: number;
    maxProjectConcurrency?: number;
    maxRunDurationMs?: number;
}
interface RunIsolation {
    directory: string;
    branch: string | null;
}
export interface ScheduledTaskRunResult {
    ok: boolean;
    skipped?: boolean;
    running?: boolean;
    queued?: boolean;
    error?: unknown;
    statusCode?: unknown;
    status?: 'sent' | 'error' | 'skipped';
    task?: ScheduledTask | null;
    sessionID?: string | undefined;
    directory?: string | undefined;
    persistError?: string;
    reason?: string;
    isolation?: RunIsolation;
}
export declare const parseScheduledCommandPrompt: (prompt: string | undefined) => {
    command: string;
    arguments: string;
} | null;
export declare const formatScheduledSessionTitle: (task: {
    name?: string;
    schedule?: {
        timezone?: string;
    };
} | null | undefined, nowMs?: number) => string;
export declare const createScheduledTasksRuntime: (deps: ScheduledTasksDependencies) => {
    start: () => Promise<void>;
    stop: () => void;
    syncAllProjects: () => Promise<void>;
    syncProject: (projectID: string) => Promise<ScheduledTask[]>;
    runNow: (projectID: string, taskID: string, mayStart?: MayStart, restoreArchived?: boolean) => Promise<ScheduledTaskRunResult>;
    getStatus: () => {
        hasEnabledScheduledTasks: boolean;
        hasRunningScheduledTasks: boolean;
        enabledScheduledTasksCount: number;
        runningScheduledTasksCount: number;
        queuedScheduledTasksCount: number;
    };
    validateTarget: (...args: Parameters<ReturnType<typeof createExistingSessionTasks>['validateTarget']>) => Promise<{
        session: import("@opencode/client").SessionInfo;
        directory: string;
        archived: boolean;
    }>;
    listEligibleTargets: (...args: Parameters<ReturnType<typeof createExistingSessionTasks>['listEligibleTargets']>) => Promise<import("./existing-session.js").EligibleScheduledTarget[]>;
    beforeScheduledTaskSend: (...args: Parameters<ReturnType<typeof createExistingSessionTasks>['beforeSend']>) => Promise<void>;
    onScheduledTaskResult: (...args: Parameters<ReturnType<typeof createExistingSessionTasks>['result']>) => Promise<ScheduledTask | null>;
    cancelWaitingPrompt: (projectID: string, taskID: import("../projects/contracts.js").ScheduledTaskInput['id']) => Promise<void>;
};
export {};

import type { OpenCode } from '@opencode/client';
import type { ScheduledTask, ScheduledTaskConfig, ScheduledTaskInput, ScheduledTaskStatus, SessionProject } from '../projects/contracts.js';
import type { createMessageQueueRuntime } from '../message-queue/runtime.js';
import type { createChatsScope } from './chats-scope.js';
import type { resolvePrimaryWorktreeRoot } from '../git/service.js';
import type { createOpenCodeLifecycleRuntime } from '../opencode/lifecycle.js';
import { type AdmissionClaim } from './once-delivery.js';
import { type RunCheckCommand } from './run-check.js';
import type { MayStart } from './start-guard.js';
export interface ExistingSessionDependencies {
    projectConfigRuntime: ScheduledTaskConfig;
    messageQueueRuntime: Pick<ReturnType<typeof createMessageQueueRuntime>, 'enqueue' | 'cancelScheduledTask'>;
    createClient: (directory: string) => Pick<ReturnType<typeof OpenCode.make>, 'session' | 'agent' | 'plugin'>;
    listProjects: () => Promise<SessionProject[]>;
    chatsScope?: ReturnType<typeof createChatsScope> | null;
    resolvePrimaryWorktreeRoot?: typeof resolvePrimaryWorktreeRoot | null;
    sessionArchive?: {
        isArchived: (sessionID: string) => boolean | Promise<boolean>;
        archiveState: (sessionID: string) => Promise<'archived' | 'active' | 'unknown'>;
        unarchiveIf: (sessionID: string, mayRestore: () => Promise<boolean>) => Promise<'restored' | 'refused' | 'failed'>;
    };
    isTrustedDirectory?: ((directory: string) => Promise<boolean>) | undefined;
    waitForOpenCodeReady?: ReturnType<typeof createOpenCodeLifecycleRuntime>['waitForOpenCodeReady'] | null;
    emitTaskRunEvent?: (event: ExistingSessionTaskRunEvent) => void;
    runCheckCommand?: RunCheckCommand | null;
    assertCheckAllowed?: (projectId: string, task: ScheduledTask) => Promise<void>;
}
export interface ExistingSessionTaskRunEvent {
    projectID: string;
    taskID: string;
    status: ScheduledTaskStatus;
    ranAt: number;
    sessionID?: string | undefined;
}
export interface ScheduledTaskProvenance {
    projectId: string;
    taskId: string;
    taskName?: string;
    scheduled?: true;
}
export interface EligibleScheduledTarget {
    sessionId: string;
    directory: string;
}
export declare const createExistingSessionTasks: ({ projectConfigRuntime, messageQueueRuntime, createClient, listProjects, chatsScope, resolvePrimaryWorktreeRoot, sessionArchive, waitForOpenCodeReady, emitTaskRunEvent, runCheckCommand, assertCheckAllowed, isTrustedDirectory }: ExistingSessionDependencies) => {
    validateTarget: (projectId: string, targetSessionId: ScheduledTaskInput['targetSessionId']) => Promise<{
        session: import("@opencode/client").SessionInfo;
        directory: string;
        archived: boolean;
    }>;
    listEligibleTargets: (projectId: string, candidates: unknown[]) => Promise<EligibleScheduledTarget[]>;
    run: (projectId: string, task: ScheduledTask, reason: 'manual' | 'scheduled', scheduledFor?: number, claimed?: AdmissionClaim, mayStart?: MayStart, restoreArchived?: boolean) => Promise<{
        ok: boolean;
        queued: boolean;
        error: string;
        skipped?: undefined;
        status?: undefined;
        sessionID?: undefined;
        directory?: undefined;
        statusCode?: undefined;
        task?: undefined;
    } | {
        ok: boolean;
        skipped: boolean;
        task: ScheduledTask | null;
        status?: undefined;
        sessionID?: undefined;
        directory?: undefined;
        queued?: undefined;
        error?: undefined;
        statusCode?: undefined;
    } | {
        ok: boolean;
        skipped: boolean;
        status?: undefined;
        sessionID?: undefined;
        directory?: undefined;
        queued?: undefined;
        error?: undefined;
        statusCode?: undefined;
        task?: undefined;
    } | {
        skipped?: undefined;
        ok: boolean;
        status: 'skipped';
        error: string;
        task: ScheduledTask | null;
        sessionID?: undefined;
        directory?: undefined;
        queued?: undefined;
        statusCode?: undefined;
    } | {
        skipped?: undefined;
        status?: undefined;
        ok: boolean;
        task: ScheduledTask | null;
        sessionID: string | undefined;
        directory: string;
        queued?: undefined;
        error?: undefined;
        statusCode?: undefined;
    } | {
        skipped?: undefined;
        status?: undefined;
        sessionID?: undefined;
        directory?: undefined;
        ok: boolean;
        queued: boolean;
        error: unknown;
        statusCode: unknown;
        task: ScheduledTask | null;
    }>;
    beforeSend: (sessionId: string, directory: string, item: {
        scheduledTask: ScheduledTaskProvenance;
        sendConfig: {
            agent?: string | undefined;
        };
    }) => Promise<void>;
    pendingAdmissions: () => number;
    result: ({ projectId, taskId }: ScheduledTaskProvenance, status: ScheduledTaskStatus, cause?: unknown) => Promise<ScheduledTask | null>;
    cancel: (projectId: string, taskId: ScheduledTaskInput['id']) => Promise<void>;
};

import { OpenCode } from '@opencode/client';
import { createPageAnswers, createRenderPageAction } from './render-page.js';
import { createSecretRequests } from './secret-request.js';
import { type WaitActionRequest } from './waits.js';
import { type createRemoteChildren, type MachineWork } from './remote-children.js';
import { createWorkNamer } from '../openchamber-sessions/work-naming.js';
import { userStatePatch } from '../session-work/state.js';
import type { AssignmentActions } from './assignment.js';
import type { PermissionReplyInput } from '@opencode/client';
import type { ControlClient } from './opencode-client.js';
import type { FormValues } from './form-answer.js';
import type { PageAnswerInput } from './render-page.js';
import type { ControlInput, ControlOptions, PendingRequests, StoredSessionMetadata } from './contracts.js';
export type { ControlOptions } from './contracts.js';
import type { ReportPatch } from './session-report.js';
import type { createOpenChamberSessionService } from '../openchamber-sessions/routes.js';
import type { AcceptedScheduledTaskService } from './schedule-input.js';
import type { KnowledgeDependencies } from './project-knowledge.js';
import type { ImageGenerationDependencies } from './generate-image.js';
import type { TerminalReadDependencies } from './terminal-read.js';
import type { createUsageReadAction as usageAction } from './usage-read.js';
import type { createFileOpenRequester } from './file-open.js';
import type { createSessionLinker } from '../openchamber-sessions/session-link.js';
import type { createLaterPages } from './later-pages.js';
import type { AcceptedDispatchResults } from './result-returns.js';
import type { createWatchRuntime } from '../watch/runtime.js';
import type { createBrowserControlRouter } from '../browser-control/provider.js';
import type { createUploadStore } from '../browser-control/uploads.js';
import type { ListedSessionRecord } from './listed-session.js';
import type { createAgentMemoryActions } from '../agent-memory/actions.js';
import type { createWorkflowRuntime } from '../workflows/runtime.js';
import { type SquadControl } from './squad-worker.js';
import type { SessionFoldersStore } from '../session-folders/store.js';
import { type SessionFolderActionsDependencies } from './session-folders.js';
interface ControlSettings {
    projects?: unknown;
    defaultModel?: unknown;
    defaultVariant?: unknown;
    defaultAgent?: unknown;
    favoriteModels?: unknown;
    recentModels?: unknown;
    hiddenModels?: unknown;
    sessionWorkEnabled?: unknown;
    sessionWorkIncludesPinned?: unknown;
    agentImageToolEnabled?: unknown;
    agentImageModel?: unknown;
    agentUsageToolEnabled?: unknown;
    agentScheduleToolEnabled?: unknown;
    agentControlToolEnabled?: unknown;
    agentTerminalToolEnabled?: unknown;
}
export interface ControlDependencies {
    readSettingsFromDiskMigrated: () => Promise<ControlSettings | null>;
    sanitizeProjects: (projects: ControlSettings['projects']) => {
        id: string;
        path: string;
        label?: string;
    }[];
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => HeadersInit;
    waitForOpenCodeReady?: (timeout: number, interval: number) => Promise<void>;
    sessionService: ReturnType<typeof createOpenChamberSessionService>;
    scheduledTaskService: AcceptedScheduledTaskService;
    chatsScope?: {
        root: string;
    } | null;
    chatRoots?: string[];
    updateSessionMetadata?: ((sessionId: string, update: (metadata: StoredSessionMetadata | undefined) => ReturnType<typeof userStatePatch> | ReportPatch, options: {
        directory: string;
    }) => Promise<{
        changed: boolean;
    }>) | null;
    isWorktreePinned?: (directory: string) => Promise<boolean>;
    browserControl?: ReturnType<typeof createBrowserControlRouter> | null;
    browserUploads?: ReturnType<typeof createUploadStore> | null;
    fileOpen?: ReturnType<typeof createFileOpenRequester> | null;
    notifyUser?: ((input: {
        title: unknown;
        body: unknown;
        showWhenFocused: unknown;
        sessionId: string | undefined;
        directory: string | undefined;
    }) => Promise<{
        status: number;
        body: {
            error?: string;
        };
    }>) | null;
    agentMemoryActions?: Pick<ReturnType<typeof createAgentMemoryActions>, 'execute'> | null;
    sessionLinks?: ReturnType<typeof createSessionLinker> | null;
    workNaming?: Omit<Parameters<typeof createWorkNamer>[0], 'getSession' | 'createError'> | null;
    projectContextRuntime?: KnowledgeDependencies['projectContextRuntime'];
    resolveProjectContextId?: KnowledgeDependencies['resolveProjectContextId'];
    isKnowledgeToolEnabled?: () => Promise<boolean>;
    isRenderToolEnabled?: () => Promise<boolean>;
    isSecretToolEnabled?: () => Promise<boolean>;
    getTerminalRuntime?: TerminalReadDependencies['getTerminalRuntime'];
    secretFiles?: Parameters<typeof createSecretRequests>[0]['files'];
    savedSecrets?: Parameters<typeof createSecretRequests>[0]['saved'];
    onPageWaitChange?: NonNullable<Parameters<typeof createPageAnswers>[0]>['onWaitChange'];
    readPendingRequests?: () => {
        [sessionID: string]: PendingRequests;
    };
    showPlan?: KnowledgeDependencies['showPlan'];
    dispatchResults?: AcceptedDispatchResults | null;
    watchRuntime?: Pick<ReturnType<typeof createWatchRuntime>, 'execute' | 'started' | 'validateGroup' | 'reports' | 'cursor'> & {
        wakes?: import('../work-board/wakes.js').Wakes;
    };
    prWatch?: WaitActionRequest['prWatch'];
    extensionWaits?: WaitActionRequest['extensionWaits'] | null;
    laterPages?: ReturnType<typeof createLaterPages> | null;
    workflowRuntime?: Pick<ReturnType<typeof createWorkflowRuntime>, 'executeAction'> | null;
    poolRuntime?: SquadControl;
    leadActions?: AssignmentActions | null;
    readTeamRules?: (owner: string) => Promise<string | null>;
    syncTeam?: Parameters<typeof createRemoteChildren>[0]['syncTeam'];
    sharePages?: Parameters<typeof createRenderPageAction>[0]['sharePages'];
    archiveStore?: {
        entry: (sessionID: string) => Promise<number | null | undefined>;
    } | null;
    isOpenCodeDirectoryTrusted?: ((directory: string) => Promise<boolean>) | null;
    createClient?: (options: Parameters<typeof OpenCode.make>[0]) => ControlClient;
    imageFsPromises?: ImageGenerationDependencies['fsPromises'];
    loadQuota?: Parameters<typeof usageAction>[0]['loadQuota'] | null;
    sleep?: (duration: number) => Promise<void>;
    now?: () => number;
    isHiddenSession?: (id: string | null, record?: ListedSessionRecord) => boolean;
    sessionFoldersStore?: SessionFoldersStore | null;
    resolveWorktreeRoot?: SessionFolderActionsDependencies['resolveWorktreeRoot'];
    machineWork?: MachineWork | null;
}
export declare const createOpenChamberControlService: (dependencies: ControlDependencies) => {
    execute: (action: string, input?: ControlInput, contextDirectory?: ControlInput['directory'], options?: ControlOptions) => Promise<any>;
    assertWorkerAction: (action: string, options: ControlOptions) => Promise<import("@opencode/client").SessionInfo | undefined>;
    resolveSessionDirectory: (sessionID: string) => Promise<string | null>;
    answerPage: (input: PageAnswerInput) => Promise<{
        answered: boolean;
    }> | {
        drawn: boolean;
        answered?: undefined;
    } | {
        drawn?: undefined;
        answered: boolean;
    };
    answerSecret: (input?: import("./secret-request.js").SecretAnswerInput) => Promise<{
        status: string;
    }>;
    secretFields: (input?: Pick<import("./secret-request.js").SecretAnswerInput, 'sessionId' | 'callId'>) => {
        fields: string[];
        reused: string[];
        saved: string[];
        savedGlobally: string[];
        savedInBoth: string[];
        canSave: boolean;
        canSaveGlobally: boolean;
    };
    isSecretWaiting: (input: Pick<import("./secret-request.js").SecretAnswerInput, 'sessionId' | 'callId'>) => boolean;
    forgetSavedSecret: (input?: Pick<import("./secret-request.js").SecretAnswerInput, 'sessionId' | 'callId' | 'env'>) => Promise<{
        fields: string[];
        reused: string[];
        saved: string[];
        savedGlobally: string[];
        savedInBoth: string[];
        canSave: boolean;
        canSaveGlobally: boolean;
    }>;
    releaseAnswerWaits: (sessionId: string) => void;
    stopSession: (sessionID: string) => Promise<boolean>;
    answerPermission: ({ sessionID, requestID, decision, message }: PermissionReplyInput) => Promise<void>;
    answerForm: ({ sessionID, formID, answer, message }: {
        sessionID: string;
        formID: string;
        answer?: FormValues | null;
        message?: string | undefined;
    }) => Promise<void>;
    dismissOpenForms: (sessionID: string) => Promise<void>;
};

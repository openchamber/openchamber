import type { SessionDirectoryCanonicalizer } from '../opencode/directory-canonicalization.js';
import { createWorktree as createWorktreeDefault, getBranches as getBranchesDefault, isExistingBranchAvailableLocally as isExistingBranchAvailableLocallyDefault, getPathsWithoutChanges as getPathsWithoutChangesDefault, getWorktreeBootstrapStatus as getWorktreeBootstrapStatusDefault, listStashes as listStashesDefault, listWorktreeArchives as listWorktreeArchivesDefault, resolveWorktreeTopLevel as resolveWorktreeTopLevelDefault, stashApply as stashApplyDefault, stashDrop as stashDropDefault, stashPush as stashPushDefault, validateWorktreeDirectory as validateWorktreeDirectoryDefault, waitForActiveWorktreeBootstrap as waitForActiveWorktreeBootstrapDefault } from '../git/index.js';
import { createSessionGoal } from '../session-goal/create.js';
import { createArchiveStore } from './archive-store.js';
import { createSessionArchive } from './session-archive.js';
import type { DirectoryTrustCheck, OpenCodeClientOptions } from './opencode-client.js';
import type { SessionClient } from './opencode-client-contract.js';
import { createSessionMetadataStore, createOpenCodeSessionMetadata, type SessionMetadata, type MetadataDecider } from './session-metadata-store.js';
import { type CreateSessionOptions } from './create-session.js';
import { type InitialPromptResult } from './initial-prompt.js';
import type { ModelSelection } from './catalog-models.js';
import { type SessionMoveWorktree } from './worktree-move.js';
import { type StartDirectoryResult } from './worktree-start-directory.js';
import type { Application } from '../shared/http-contracts.js';
import type { WorktreeSetupInput, DirectoryValidation } from '../projects/contracts.js';
import type { createChatsScope } from '../scheduled-tasks/chats-scope.js';
import type { createFeatureRoutesRuntime } from '../server-frame/feature-routes-runtime.js';
import type { createRoutingRuntime } from '../routing/runtime.js';
import type { createWorktreeBootstrapStore } from '../git/worktree-bootstrap-storage.js';
export interface SessionPayload {
    entries?: unknown;
    linked?: unknown;
    extension?: unknown;
    model?: unknown;
    providerID?: unknown;
    modelID?: unknown;
    goal?: unknown;
    goalTokenBudget?: unknown;
    ids?: unknown;
    archivedAt?: unknown;
    projectId?: unknown;
    projectID?: unknown;
    directory?: unknown;
    pullRequest?: unknown;
    worktree?: unknown;
    setUpstream?: unknown;
    patch?: unknown;
    expected?: unknown;
    title?: unknown;
    prompt?: unknown;
    agent?: unknown;
    variant?: unknown;
    promptedBySessionId?: unknown;
    messageId?: unknown;
    carry?: unknown;
}
interface SessionSettings {
    projects?: unknown;
    defaultAgent?: unknown;
    defaultModel?: unknown;
    defaultVariant?: unknown;
    chatsDefaultAgent?: unknown;
    chatsDefaultModel?: unknown;
    chatsDefaultVariant?: unknown;
    lastUsedEfforts?: unknown;
    hiddenModels?: unknown;
    lastSelectedModel?: unknown;
}
interface SessionProject {
    id: string;
    path: string;
}
type MetadataStore = ReturnType<typeof createSessionMetadataStore>;
type FeatureRoutesRuntime = ReturnType<typeof createFeatureRoutesRuntime>;
type BootstrapStore = ReturnType<typeof createWorktreeBootstrapStore>;
export interface SessionServiceDependencies extends Pick<CreateSessionOptions, 'indexCreated'> {
    getSessionDirectoryCanonicalizer?: SessionDirectoryCanonicalizer | null;
    chatsScope?: ReturnType<typeof createChatsScope> | null;
    readSettingsFromDiskMigrated: () => Promise<SessionSettings | null>;
    sanitizeProjects: (projects: SessionSettings['projects']) => SessionProject[];
    validateDirectoryPath: (directory: string | null) => Promise<DirectoryValidation>;
    buildOpenCodeUrl: (route: string, query: string) => string;
    getOpenCodeAuthHeaders: Parameters<typeof createOpenCodeSessionMetadata>[0]['getOpenCodeAuthHeaders'];
    waitForOpenCodeReady?: (timeout: number, interval: number) => Promise<void>;
    emitSessionCreatedEvent?: (event: SessionCreatedEvent) => void;
    broadcastGlobalUiEvent?: (event: {
        type: string;
        properties: {
            sessionID: string;
            archivedAt?: number | null;
            metadata?: SessionMetadata | undefined;
        };
    }, options?: {
        directory?: string;
    }) => void;
    onSessionArchived?: ((sessionID: string, archivedAt: number | null) => void) | null;
    createSessionGoal?: typeof createSessionGoal;
    sessionKnowledgeRuntime?: {
        sync: (sessionID: string, directory: string, responseStyle?: string) => Promise<boolean | void>;
    } | null;
    worktreeBootstrapStore: BootstrapStore;
    hydrateWorktreeCheckout: FeatureRoutesRuntime['hydrateBoundCheckout'];
    createChangeRequestWorktree?: ((input: {
        directory: string;
        number: number;
        name?: string;
        branchName?: string;
        startCommand?: string;
        createCommand?: string;
    }) => Promise<SessionMoveWorktree>) | null;
    dataDir?: string | null;
    archiveStore?: ReturnType<typeof createArchiveStore> | null;
    openCodeArchive?: Parameters<typeof createSessionArchive>[0]['openCode'] | null;
    sessionMetadataStore?: MetadataStore | null;
    persistSessionMetadata?: MetadataStore['setSessionMetadata'] | null;
    updateSessionMetadata?: MetadataStore['updateSessionMetadata'] | null;
    createOpenCodeClient?: (options: OpenCodeClientOptions) => SessionClient;
    createWorktree?: typeof createWorktreeDefault;
    getWorktreeBootstrapStatus?: typeof getWorktreeBootstrapStatusDefault;
    disposeWorktreeInstance?: ((directory: string) => Promise<void>) | undefined;
    waitForActiveWorktreeBootstrap?: typeof waitForActiveWorktreeBootstrapDefault;
    getBranches?: typeof getBranchesDefault;
    isExistingBranchAvailableLocally?: typeof isExistingBranchAvailableLocallyDefault;
    stashPush?: typeof stashPushDefault;
    getPathsWithoutChanges?: typeof getPathsWithoutChangesDefault;
    stashApply?: typeof stashApplyDefault;
    stashDrop?: typeof stashDropDefault;
    listStashes?: typeof listStashesDefault;
    listWorktreeArchives?: typeof listWorktreeArchivesDefault;
    resolveWorktreeTopLevel?: typeof resolveWorktreeTopLevelDefault;
    validateWorktreeDirectory?: typeof validateWorktreeDirectoryDefault;
    resolveAutoSelection?: ReturnType<typeof createRoutingRuntime>['resolveAutoSelection'] | null;
    isAutoReady?: (() => Promise<boolean>) | null;
    readProjectSetup?: ((projectID: string) => Promise<WorktreeSetupInput>) | null;
    isOpenCodeDirectoryTrusted?: DirectoryTrustCheck | null;
}
export interface SessionCreatedEvent {
    sessionID: string;
    directory: string;
    projectID?: string;
    sourceSessionID?: string;
    title?: string;
    worktree?: SessionMoveWorktree;
    model?: ModelSelection;
    agent?: string;
    variant?: string;
    promptDispatched: boolean;
    dispatchedAsCommand: boolean;
    goalEnabled?: boolean;
    goalTokenBudget?: number;
    createdAt: number;
}
export interface CreateResult extends InitialPromptResult {
    sessionId: string;
    directory: string;
    projectId?: string;
    title?: string;
    worktree?: SessionMoveWorktree;
    model?: ModelSelection;
    agent?: string;
    variant?: string;
    goalEnabled?: boolean;
    goalTokenBudget?: number;
    startDirectoryFallback?: NonNullable<StartDirectoryResult['fallback']>;
    untrustedSetupCommandsSkipped?: string[];
    lead?: true;
}
export interface ExistingResult extends CreateResult {
    action: 'send' | 'fork';
    sourceSessionId?: string;
    baselineAssistantMessageId?: string;
    baselineIdleRecordId?: string | null;
    resumedOwnWork?: true;
    model: ModelSelection;
}
type CreateOptions = Pick<CreateSessionOptions, 'titleByUser' | 'startedByExtension' | 'operatorParentId' | 'authority' | 'remoteOwner' | 'remoteHubLabel' | 'chosenByAuto' | 'lead'> & {
    beforePrompt?: (sessionId: string) => Promise<void>;
};
export declare const createOpenChamberSessionService: (dependencies: SessionServiceDependencies) => {
    create: (payload?: SessionPayload, options?: CreateOptions) => Promise<CreateResult>;
    resolveDirectory: (payload: SessionPayload) => Promise<string>;
    projectPathFor: (directory: string) => Promise<string>;
    archive: (payload?: SessionPayload) => Promise<{
        archived: {
            id: string;
            archivedAt: number;
        }[];
        failedIds: string[];
    }>;
    unarchive: (payload?: SessionPayload) => Promise<{
        restored: {
            id: string;
            archivedAt: null;
        }[];
        failedIds: string[];
    }>;
    archiveStore: {
        load: () => Promise<{
            ok: boolean;
            entries: Record<string, number | null>;
        }>;
        getAll: ({ requireComplete }?: {
            requireComplete?: boolean;
        }) => Promise<{
            [k: string]: number | null;
        }>;
        entry: (id: import("@opencode/client").JsonValue | undefined) => Promise<number | null | undefined>;
        forget: (ids: import("@opencode/client").JsonValue | undefined) => Promise<{
            failedIds: string[];
        }>;
        filePath: string;
    };
    sessionArchive: {
        archive: (ids: string[], stamp: number) => Promise<{
            archived: {
                id: string;
                archivedAt: number;
            }[];
            failedIds: string[];
        }>;
        unarchive: (ids: string[]) => Promise<{
            restored: {
                id: string;
                archivedAt: null;
            }[];
            failedIds: string[];
        }>;
        unarchiveIf: (id: string, mayRestore: () => Promise<boolean>) => Promise<"failed" | "refused" | "restored">;
        archivedAt: (sessionID: string) => Promise<number | null>;
        deleteIfArchivedBefore: (id: string, cutoff: number, directory: string | undefined) => Promise<"deleted" | "kept" | "missing">;
        runForSession: <Result>(key: string, task: () => Promise<Result>) => Promise<Result>;
        isArchived: (sessionID: string) => Promise<boolean>;
        archiveState: (sessionID: string, { signal }?: import("./session-archive.js").ArchiveReadOptions) => Promise<"active" | "archived" | "unknown">;
        migrateLegacy: () => Promise<number>;
    };
    sessionMetadataStore: {
        get: (sessionID: string | null, { directory, signal }?: import("./session-metadata-store.js").MetadataReadOptions) => Promise<SessionMetadata>;
        setSessionMetadata: (sessionID: string, patch: SessionMetadata, { directory }?: import("./session-metadata-store.js").MetadataReadOptions) => Promise<SessionMetadata>;
        updateSessionMetadata: (sessionID: string, decide: MetadataDecider, { directory }?: import("./session-metadata-store.js").MetadataReadOptions) => Promise<{
            metadata: SessionMetadata;
            changed: boolean;
        }>;
        listUnmigrated: () => Promise<{
            [k: string]: SessionMetadata;
        }>;
        legacyPath: string;
    };
    setMetadata: (sessionID: string | undefined, payload?: SessionPayload) => Promise<{
        metadata: SessionMetadata | undefined;
    }>;
    compareAndSetMetadata: (sessionID: string | undefined, payload?: SessionPayload) => Promise<{
        metadata: SessionMetadata | undefined;
        conflict: boolean;
    }>;
    getMetadata: (sessionID: string | undefined, directory?: string) => Promise<{
        metadata: SessionMetadata;
    }>;
    setSessionLinks: (sessionID: string | undefined, payload?: SessionPayload | null) => Promise<{
        metadata: SessionMetadata | undefined;
    }>;
    send: (sessionID: string | undefined, payload: SessionPayload | null | undefined, senderSessionId?: string) => Promise<ExistingResult>;
    fork: (sessionID: string | undefined, payload: SessionPayload | null | undefined, beforePrompt?: (sessionId: string) => void) => Promise<ExistingResult>;
    moveToWorktree: (sessionID: string, payload?: SessionPayload) => Promise<import("./worktree-move.js").MoveWorktreeResult>;
};
export declare const registerOpenChamberSessionRoutes: (app: Application, dependencies: SessionServiceDependencies & {
    sessionService?: ReturnType<typeof createOpenChamberSessionService>;
}) => void;
export {};

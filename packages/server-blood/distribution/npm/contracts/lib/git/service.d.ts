import type { GitEnvironment, GitCommandOptions, GitCommandResult, PlannedRemote, WorktreeBootstrapState, BootstrapOptions, WorktreeCreateInput, WorktreeServerOptions, WorktreeCreateResult, WorktreeRemovalInput, WorktreeArchiveInput, IntegratePlanInput, DiffOptions, CommitDiffOptions, RangeOptions, DiffStats, WorktreeTopologyEvent, LogOptions, HunkAction, PathDiffResult, CommitFile, PostCheckoutHookAction, RepositoryGitPaths } from './service-contracts.js';
export type { RepositoryGitPaths } from './service-contracts.js';
export declare const waitForActiveWorktreeBootstrap: (directory: string) => Promise<void>;
export declare const getGitBinary: () => string;
export declare const configureGitEnvironment: (runtime: GitEnvironment | null) => void;
export declare const buildGitEnv: (directory: string, withSshAgent?: boolean) => Promise<NodeJS.ProcessEnv>;
export declare function getRepositoryRoot(directory: string): Promise<string>;
export declare const runGitCommand: (cwd: string, args: string[], { env: envOverride, timeoutMs, input, indexFile, local, network, signal }?: GitCommandOptions) => Promise<GitCommandResult>;
export declare const ensureWorktreeLongpaths: (directory: string) => Promise<void>;
export declare const populateWorktreeWithLockRecovery: (directory: string) => Promise<void>;
export declare const inspectContributorCheckoutActions: (directory: string, provenance: {
    sourceSha: string;
    setupCommand?: string;
}) => Promise<Readonly<{
    state: "awaiting-trust";
    actions: readonly (PostCheckoutHookAction | {
        kind: 'project-start-command' | 'setup-command';
        command: string;
    })[];
    digest: string;
}>>;
export declare function resolvePrimaryWorktreeRoot(directory: string): Promise<{
    root: string;
}>;
export declare function resolveRepositoryGitPaths(directory: string): Promise<RepositoryGitPaths>;
export declare function parseRemoteListing(names: string[], listing: string): {
    name: string;
    fetchUrl: string;
    pushUrl: string;
}[];
export declare function getRepositoryRemoteUrls(directory: string, plannedRemote?: PlannedRemote): Promise<{
    name: string;
    fetchUrl: string;
    pushUrl: string;
}[]>;
export declare function resolveWorktreeTopLevel(directory: string): Promise<{
    root: string;
    prefix?: undefined;
} | {
    root: string;
    prefix: string;
}>;
export declare function getCommitSummaries<Shas>(directory: string, shas: Shas): Promise<{
    commits: {
        sha: string;
        short: string;
        subject: string;
    }[];
}>;
export declare function computeIntegratePlan(input?: IntegratePlanInput): Promise<{
    repoRoot: string;
    sourceBranch: string;
    targetBranch: string;
    commits: string[];
}>;
export declare function getIntegrateConflictDetails<Path>(tmpDir: Path): Promise<{
    statusPorcelain: string;
    unmergedFiles: string[];
    diff: string;
    currentPatchMeta: string;
    currentPatch: string;
}>;
export declare function isIntegrateInProgress<Path>(tmpDir: Path): Promise<{
    inProgress: boolean;
}>;
export declare const { integrateWorktreeCommits, abortIntegrate, continueIntegrate, listIntegrateConflicts }: {
    integrateWorktreeCommits: (input?: IntegratePlanInput) => Promise<{
        kind: 'conflict';
        state: {
            repoRoot: string;
            tempWorktreePath: string;
            revision: number;
            sourceBranch: string;
            targetBranch: string;
            targetSha: string;
            pickBase: string;
            commits: string[];
            skippedCommits: string[];
            remainingCommits: string[];
            currentCommit: string;
            finish: {
                outcome: "aborted" | "published" | "publishing";
                moved: number;
                result?: string | undefined;
            } | undefined;
        };
        details: import("./integrate.js").IntegrateConflictDetails;
        message: string | undefined;
        reason: ("alreadyOpen" | "changed" | "sessionsHeld") | undefined;
    } | {
        kind: 'busy';
    } | {
        kind: 'success';
        moved: number;
    } | {
        kind: 'noop';
        reason: string;
    }>;
    abortIntegrate: (input?: import("./service-contracts.js").IntegrateStateInput) => Promise<{
        kind: 'conflict';
        state: {
            repoRoot: string;
            tempWorktreePath: string;
            revision: number;
            sourceBranch: string;
            targetBranch: string;
            targetSha: string;
            pickBase: string;
            commits: string[];
            skippedCommits: string[];
            remainingCommits: string[];
            currentCommit: string;
            finish: {
                outcome: "aborted" | "published" | "publishing";
                moved: number;
                result?: string | undefined;
            } | undefined;
        };
        details: import("./integrate.js").IntegrateConflictDetails;
        message: string | undefined;
        reason: ("alreadyOpen" | "changed" | "sessionsHeld") | undefined;
    } | {
        kind: 'busy';
    } | {
        kind: 'gone';
    } | {
        success: boolean;
        kind: "aborted" | "kept" | "success";
        moved: number;
        kept: boolean;
        sessionsMoved: number;
        sessionsDirectory: string | null;
    }>;
    continueIntegrate: (input?: import("./service-contracts.js").IntegrateStateInput) => Promise<{
        kind: 'conflict';
        state: {
            repoRoot: string;
            tempWorktreePath: string;
            revision: number;
            sourceBranch: string;
            targetBranch: string;
            targetSha: string;
            pickBase: string;
            commits: string[];
            skippedCommits: string[];
            remainingCommits: string[];
            currentCommit: string;
            finish: {
                outcome: "aborted" | "published" | "publishing";
                moved: number;
                result?: string | undefined;
            } | undefined;
        };
        details: import("./integrate.js").IntegrateConflictDetails;
        message: string | undefined;
        reason: ("alreadyOpen" | "changed" | "sessionsHeld") | undefined;
    } | {
        kind: 'busy';
    } | {
        kind: 'gone';
    } | {
        success: boolean;
        kind: "aborted" | "kept" | "success";
        moved: number;
        kept: boolean;
        sessionsMoved: number;
        sessionsDirectory: string | null;
    }>;
    resumeFinishing: (directory: string) => void;
    listIntegrateConflicts: <Value>(directory: Value) => Promise<{
        kind: 'conflict';
        state: {
            repoRoot: string;
            tempWorktreePath: string;
            revision: number;
            sourceBranch: string;
            targetBranch: string;
            targetSha: string;
            pickBase: string;
            commits: string[];
            skippedCommits: string[];
            remainingCommits: string[];
            currentCommit: string;
            finish: {
                outcome: "aborted" | "published" | "publishing";
                moved: number;
                result?: string | undefined;
            } | undefined;
        };
        details: import("./integrate.js").IntegrateConflictDetails;
        message: string | undefined;
        reason: ("alreadyOpen" | "changed" | "sessionsHeld") | undefined;
    }[]>;
    takeMissedRead: (directory: string) => Promise<boolean>;
};
export declare function isExistingBranchAvailableLocally(directory: string, existingBranch: string): Promise<boolean>;
export declare const isBranchKeptOnWorktreeRemoval: (primaryWorktree: string, branchName: string) => Promise<boolean>;
export declare function isGitRepository(directory: string, options?: {
    strict?: boolean;
    failOnGitError?: boolean;
}): Promise<boolean>;
export declare function getGlobalIdentity(): Promise<{
    userName: string | null;
    userEmail: string | null;
    sshCommand: string | null;
}>;
export declare function getRemoteUrl(directory: string, remoteName?: string): Promise<string | null>;
export declare function getCurrentIdentity(directory: string): Promise<{
    userName: string | null;
    userEmail: string | null;
    sshCommand: string | null;
}>;
export declare function hasLocalIdentity(directory: string): Promise<boolean>;
export declare function clearLocalIdentity(directory: string): Promise<boolean>;
export declare function setLocalIdentity(directory: string, profile: {
    userName: string;
    userEmail: string;
    signCommits?: unknown;
    signingKey?: unknown;
}): Promise<boolean>;
export declare function configureRepositoryTransport(directory: string, { credentialHelper, sshCommand }?: {
    credentialHelper?: string | null;
    sshCommand?: string | null;
}): Promise<boolean>;
export declare function getStatus(directory: string, options?: {
    mode?: string | undefined;
}): Promise<{
    current: string | null;
    tracking: string | null;
    unborn: boolean;
    headCommit: string | null;
    ahead: number;
    behind: number;
    aheadBase: string | null;
    upstreamComparison: {
        remote: string;
        branch: string;
        ahead: number;
        behind: number;
    } | null | undefined;
    files: {
        path: string;
        index: string;
        working_dir: string;
        previousPath: string | undefined;
    }[];
    isClean: boolean;
    diffStats: {
        staged: Record<string, DiffStats>;
        working: Record<string, DiffStats>;
    } | undefined;
    mergeInProgress: {
        head: string;
        message: string;
    } | null;
    rebaseInProgress: {
        headName: string;
        onto: string;
    } | null;
}>;
export declare function getTrackingBranch(directory: string): Promise<string | null>;
export declare function getCheckedOutBranch(directory: string): Promise<string>;
export declare function getPathsWithoutChanges(directory: string, paths: string[]): Promise<string[]>;
export declare function isAncestorOfHead(directory: string, sha: string): Promise<boolean>;
export declare function isPatchEquivalentOfHead(directory: string, sha: string): Promise<boolean>;
export declare function getDiff(directory: string, { path: filePath, staged, contextLines, previousPath }?: DiffOptions): Promise<string>;
export declare function getPathDiff(directory: string, { path: filePath, staged, contextLines, previousPath }?: DiffOptions): Promise<{
    diff: string;
    submodule: null;
} | {
    diff: string;
    submodule: {
        headCommit: string | null;
        indexCommit: string | null;
        worktreeCommit: string | null;
        hasTrackedChanges: boolean;
        hasUntrackedFiles: boolean;
        hasConflict: boolean;
    };
}>;
export declare function getPathDiffs(directory: string, { paths: filePaths, staged, contextLines, concurrency }?: {
    paths?: string[];
    staged?: boolean;
    contextLines?: number;
    concurrency?: number;
}): Promise<PathDiffResult[]>;
export declare function listUntrackedPaths(directory: string): Promise<string[]>;
export declare function getUntrackedDiffs(directory: string, filePaths?: string[], { concurrency, contextLines }?: {
    concurrency?: number | undefined;
    contextLines?: number | undefined;
}): Promise<string[]>;
export declare const refreshRemoteRef: (directory: string, ref: string, { force, fetchBranch }?: {
    force?: boolean;
    fetchBranch?: import("./refresh-remote-ref.js").RemoteBranchFetcher | undefined;
}) => Promise<import("./refresh-remote-ref.js").RefreshRemoteRefResult>;
export declare function getRangeDiff(directory: string, { base, head, path: filePath, previousPath, contextLines, includeWorkingTree }?: RangeOptions): Promise<string>;
export declare const getRangeFileVersions: (directory: string, { base, head, path: filePath, previousPath, includeWorkingTree }?: RangeOptions) => Promise<{
    original: string;
    modified: string;
}>;
export declare function parseBranchCreationSource(reflogText: string): string | null;
export declare function getBranchBase(directory: string, branch: string): Promise<{
    base: string | null;
}>;
export declare function getRangeFiles(directory: string, { base, head, includeWorkingTree }?: RangeOptions): Promise<{
    path: string;
    status: string;
    previousPath: string | undefined;
}[] | {
    path: string;
    status: string;
    previousPath: string | undefined;
    revision: string;
}[]>;
export declare function getFileDiff(directory: string, { path: filePath, staged, previousPath }?: DiffOptions): Promise<{
    original: string;
    modified: string;
    path: string;
    isBinary: boolean;
    submodule: {
        headCommit: string | null;
        indexCommit: string | null;
        worktreeCommit: string | null;
        hasTrackedChanges: boolean;
        hasUntrackedFiles: boolean;
        hasConflict: boolean;
    };
} | {
    submodule?: undefined;
    original: string;
    modified: string;
    path: string;
    isBinary: boolean;
}>;
export declare function revertFile(directory: string, filePath: string, options?: {
    scope?: unknown;
}): Promise<void>;
export declare function applyHunk(directory: string, filePath: string, options?: {
    action?: HunkAction;
    patch?: string;
}): Promise<void>;
export declare const { listStashes, listStashesWithActions, countStashFiles, stashApply, stashDrop, stashPop }: {
    listStashes: (directory: string) => Promise<{
        ref: string;
        hash: string;
        message: string;
        relativeTime: string;
    }[]>;
    listStashesWithActions: (directory: string) => Promise<import("./stash.js").StashListState>;
    countStashFiles: <Refs>(directory: string, refs?: Refs) => Promise<Record<string, number>>;
    stashApply: (directory: string, options?: {
        ref?: unknown;
    }) => Promise<{
        success: boolean;
        ref: string;
    }>;
    stashDrop: (directory: string, options?: {
        ref?: unknown;
    }) => Promise<{
        success: boolean;
        ref: string;
    }>;
    stashPop: (directory: string, options?: {
        ref?: unknown;
    }) => Promise<{
        success: boolean;
        ref: string;
    }>;
};
export declare function stashPush(directory: string, options?: {
    message?: unknown;
    paths?: unknown;
}): Promise<{
    success: boolean;
    created: boolean;
    message: string;
    output: string;
}>;
export declare function stageFiles<Paths>(directory: string, paths: Paths): Promise<void>;
export declare function unstageFiles<Paths>(directory: string, paths: Paths): Promise<void>;
export declare function commit(directory: string, message: string, options?: {
    files?: unknown;
    stageFiles?: unknown;
    addAll?: unknown;
}): Promise<{
    success: boolean;
    commit: string;
    branch: string;
    summary: {
        changes: number;
        insertions: number;
        deletions: number;
    };
}>;
export declare function getBranches(directory: string, { remote }?: {
    remote?: string | undefined;
}): Promise<{
    all: string[];
    current: string;
    branches: {
        [key: string]: import("simple-git").BranchSummaryBranch;
    };
    defaultBranches: Record<string, string>;
}>;
export declare function getUnpushedBranchCounts(directory: string, branchNames: string[]): Promise<{
    counts: Record<string, number>;
}>;
export declare function createBranch(directory: string, branchName: string, options?: {
    startPoint?: string;
}): Promise<{
    success: boolean;
    branch: string;
}>;
export declare function checkoutBranch(directory: string, branchName: string): Promise<{
    success: boolean;
    branch: string;
}>;
export declare function checkoutCommit(directory: string, hash: string): Promise<{
    success: boolean;
}>;
export declare function cherryPick(directory: string, hash: string): Promise<{
    success: boolean;
    conflict: boolean;
    conflictFiles: string[] | never[];
} | {
    success: boolean;
    conflict: boolean;
}>;
export declare function revertCommit(directory: string, hash: string): Promise<{
    success: boolean;
    conflict: boolean;
    conflictFiles: string[] | never[];
} | {
    success: boolean;
    conflict: boolean;
}>;
export declare function resetToCommit(directory: string, hash: string, mode: string, force?: boolean): Promise<{
    success: boolean;
}>;
export declare function getWorktrees(directory: string): Promise<{
    head: string;
    name: string;
    branch: string;
    path: string;
    prunable: boolean;
    title: string | undefined;
    pinnedAt: number | undefined;
    pinList: string | undefined;
}[]>;
export declare const toTaskTitle: (description: string | undefined) => string;
export declare function setWorktreePinned(directory: string, pinned: boolean, list?: string | null, now?: number): Promise<{
    pinned: boolean;
    branch: string;
}>;
export declare function isWorktreeDirectoryPinned(directory: string): Promise<boolean>;
export declare const readGitConfigValue: (directory: string, key: string) => Promise<string>;
export declare const writeGitConfigValue: (directory: string, key: string, value: string) => Promise<void>;
export declare function setWorktreeTaskTitle(directory: string, input?: {
    by?: string;
    title?: string;
}): Promise<{
    applied: boolean;
    title: string;
    branch: string;
    by: string;
}>;
export declare function markGeneratedBranchName(directory: string, branch: string, prefix?: string | null): Promise<void>;
export declare function readRenameableGeneratedBranch(directory: string, checkedOutBranch?: string | null): Promise<string | null>;
export declare function renameGeneratedWorktreeBranch(directory: string, newName: string): Promise<{
    from: string;
    to: string;
} | null>;
export declare function seedBranchTaskTitle(directory: string, branch: string, rawTitle: string): Promise<void>;
export declare function subscribeWorktreeTopologyChanges(listener: (event: WorktreeTopologyEvent) => void): () => void;
export declare function observeWorktreeTopology(directory: string): Promise<void>;
export declare function validateWorktreeCreate(directory: string, input?: WorktreeCreateInput, { bootstrapStore }?: BootstrapOptions): Promise<{
    ok: boolean;
    errors: {
        code: string;
        message: string;
        setupFailed?: true;
    }[];
    resolved: {
        mode: string;
        localBranch: string | null;
    };
} | {
    resolved?: undefined;
    ok: boolean;
    errors: {
        code: string;
        message: string;
    }[];
}>;
export declare function previewWorktreeCreate(directory: string, input?: WorktreeCreateInput): Promise<{
    name: string;
    branch: string;
    path: string;
}>;
export declare function createWorktree(directory: string, input?: WorktreeCreateInput, serverOptions?: WorktreeServerOptions): Promise<WorktreeCreateResult>;
export declare function getWorktreeBootstrapStatus(directory: string, { bootstrapStore, disposeInstance, recover }?: BootstrapOptions): Promise<WorktreeBootstrapState>;
export declare function getWorktreeBootstrapGateStatus(directory: string, { bootstrapStore, disposeInstance }?: BootstrapOptions): Promise<WorktreeBootstrapState>;
export declare function completeWorktreeCheckoutHydration(directory: string, { bootstrapStore, disposeInstance }?: BootstrapOptions & Pick<WorktreeRemovalInput, 'disposeInstance'>): Promise<WorktreeBootstrapState | null>;
export declare function waitForWorktreeRemoval(directory: string): Promise<void>;
export declare function teardownWorktree(directory: string, input?: WorktreeRemovalInput): Promise<boolean>;
export declare function removeWorktree(directory: string, input?: WorktreeRemovalInput, { bootstrapStore }?: BootstrapOptions): Promise<boolean>;
export declare function snapshotWorktree(directory: string, input?: {
    ref?: unknown;
}): Promise<{
    ref: string;
    commit: string;
    head: string;
}>;
export declare function listWorktreeArchives(directory: string): Promise<{
    path: string;
    branch: string;
    title: string;
    archivedAt: number;
    sessionIds: string[];
    id: string;
    ref: string;
    commit: string;
    head: string;
    branchExists: boolean;
}[]>;
export declare function archiveWorktree(directory: string, input?: WorktreeArchiveInput, options?: BootstrapOptions): Promise<{
    path: string;
    branch: string;
    title: string;
    archivedAt: number;
    sessionIds: string[];
    id: string;
    ref: string;
    commit: string;
    head: string;
    branchExists: boolean;
}>;
export declare function restoreWorktreeArchive(directory: string, input?: {
    id?: unknown;
}): Promise<{
    id: string;
    conflicts: boolean;
}>;
export declare function deleteWorktreeArchive(directory: string, input?: {
    id?: unknown;
    deleteBranch?: boolean;
}): Promise<{
    id: string;
    branchDeleted: boolean;
}>;
export declare function deleteBranch(directory: string, branch: string, options?: {
    ifExists?: boolean;
    force?: unknown;
}): Promise<{
    success: boolean;
}>;
export declare function resolveBaseRefForLog(from: string | undefined, checkRef: (ref: string) => Promise<boolean>): Promise<string | undefined>;
export declare function getLog(directory: string, options?: LogOptions): Promise<{
    all: {
        hash: string;
        date: string;
        message: string;
        refs: string;
        body: string;
        author_name: string;
        author_email: string;
        filesChanged: number;
        insertions: number;
        deletions: number;
        parents: string[];
    }[];
    latest: {
        hash: string;
        date: string;
        message: string;
        refs: string;
        body: string;
        author_name: string;
        author_email: string;
        filesChanged: number;
        insertions: number;
        deletions: number;
        parents: string[];
    };
    total: number;
} | {
    all: never[];
    latest: null;
    total: number;
}>;
export declare function isLinkedWorktree(directory: string): Promise<boolean>;
export declare function validateWorktreeDirectory(directory: string, worktreeRoot: string): Promise<{
    valid: boolean;
    insideWorktreeRoot: boolean;
    resolvedWorktreeRoot: null;
    resolvedCwd: null;
} | {
    valid: boolean;
    insideWorktreeRoot: boolean;
    resolvedWorktreeRoot: string;
    resolvedCwd: string;
}>;
export declare function canonicalizeWorktreeState(directory: string): Promise<{
    worktreeRoot: null;
    cwd: null;
    branch: null;
    headState: string;
    worktreeStatus: string;
    legacy: boolean;
    degraded: boolean;
    attentionReason: null;
} | {
    worktreeRoot: string | null;
    cwd: string;
    branch: string | null;
    headState: "branch" | "detached" | "unborn";
    worktreeStatus: string;
    legacy: boolean;
    degraded: boolean;
    attentionReason: "cherry-pick" | "merge" | "rebase" | "revert" | null;
}>;
export declare function getCommitDiff(directory: string, { hash, path: filePath, previousPath, contextLines }?: CommitDiffOptions): Promise<string>;
export declare function getCommitFiles<Hash>(directory: string, commitHash: Hash): Promise<{
    files: CommitFile[];
}>;
export declare function renameBranch(directory: string, oldName: string, newName: string): Promise<{
    success: boolean;
    branch: string;
}>;
export declare function getRemotes(directory: string): Promise<{
    name: string;
    fetchUrl: string;
    pushUrl: string;
}[]>;
export declare function removeRemote(directory: string, options?: {
    remote?: string;
}): Promise<{
    success: boolean;
}>;
export declare function rebase(directory: string, options?: {
    onto?: string;
}): Promise<{
    success: boolean;
    conflict: boolean;
    conflictFiles: string[] | never[];
} | {
    success: boolean;
    conflict: boolean;
}>;
export declare function abortRebase(directory: string): Promise<{
    success: boolean;
}>;
export declare function merge(directory: string, options?: {
    branch?: string;
}): Promise<{
    success: boolean;
    conflict: boolean;
    conflictFiles: string[] | never[];
} | {
    success: boolean;
    conflict: boolean;
}>;
export declare function abortMerge(directory: string): Promise<{
    success: boolean;
}>;
export declare function continueRebase(directory: string): Promise<{
    success: boolean;
    conflict: boolean;
    conflictFiles: string[] | never[];
} | {
    success: boolean;
    conflict: boolean;
}>;
export declare function continueMerge(directory: string): Promise<{
    success: boolean;
    conflict: boolean;
    conflictFiles: string[] | never[];
} | {
    success: boolean;
    conflict: boolean;
}>;
export declare function getConflictDetails(directory: string): Promise<{
    statusPorcelain: string;
    unmergedFiles: string[];
    diff: string;
    headInfo: string;
    operation: string;
}>;
export declare function getCommitFileDiff(directory: string, hash: string, filePath: string, isBinary: boolean, previousPath?: string): Promise<{
    original: string;
    modified: string;
    isBinary: boolean;
}>;

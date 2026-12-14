import { isStagedStatusFile } from '@/components/views/diffView/diffData';
import { useStableCallback } from '@/hooks/useStableCallback';
import React from 'react';
import { z } from 'zod';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useConfigStore } from '@/stores/useConfigStore';
import type { GitIdentityProfile } from '@/lib/api/types';
import { useGitIdentitiesStore } from '@/stores/useGitIdentitiesStore';
import { useShallow } from 'zustand/react/shallow';
import { useGitmojiList } from '@/hooks/useGitmojiList';
import { copyTextToClipboard } from '@/lib/clipboard';
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey } from '@/lib/runtime-switch';
import { normalizePath } from '@/lib/pathNormalization';
import {
  useGitStore,
  useGitStatus,
  useGitBranches,
  useGitLog,
  useGitIdentity,
  useIsGitRepo,
  useGitLoadingStatus,
} from '@/stores/useGitStore';
import { useProjectRepositories } from '@/hooks/useProjectRepositories';
import { useWorktreeBootstrapPending } from '@/hooks/useWorktreeBootstrapPending';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useUIStore, type PendingDiffScope } from '@/stores/useUIStore';
import { useWalkthroughStore } from '@/stores/useWalkthroughStore';
import { useReviewFlowStart } from '@/components/session/useReviewFlowStart';
import { useLastTurnDiff } from '@/components/views/useLastTurnDiff';
import { useChangeRequestTerm, useSourceControlProviders } from '@/lib/source-control/providers/registry';
import { useDiffViewEditor } from '@/components/views/diffView/useDiffViewEditor';
import type { CommitConflictResult } from '@/components/views/git/useCommitActions';
import type { DiffData } from '@/components/views/diffView/types';
import type { WalkthroughTarget } from '@/lib/walkthrough/types';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';
import { panelContentDirectory } from '@/lib/spaces/space-creation-requests';
import { useDetectedWorktreeMetadata } from '@/hooks/useDetectedWorktreeRoot';
import { useSessionWorktreeStore } from '@/sync/session-worktree-store';
import { getSessionWorktreeRepairActions, getMutationBlockingReasons } from '@/sync/session-worktree-contract';
import { useIntegrateConflicts } from '@/components/views/git/useIntegrateConflicts';
import { formatGitMutationBlockingReason, gitRequestErrorMessage } from '@/components/views/git/gitRequestErrorMessage';
import type { OperationLogEntry } from '@/components/views/git/BranchIntegrationSection';
import {
  createRemoteBranchIntegrationTargets,
  resolveBranchIntegrationRef,
  type BranchIntegrationRemoteBranch,
  type BranchIntegrationTarget,
} from '@/components/views/git/branchIntegration';
import { deriveBaseBranch } from '@/components/views/git/baseBranch';
import { isConflictedStatusFile } from '@/components/views/git/changeStatus';
import { getFreshestSourceControlStatusForBranch, useGitHubPrStatusStore } from '@/stores/useGitHubPrStatusStore';
import { getSourceControlAuthKey, getSourceControlReadContextAuthState, useSourceControlAuthStore, useConnectedAccountIds } from '@/stores/useSourceControlAuthStore';
import { useRepositoryBinding } from '@/lib/source-control/repository-binding';
import { useBranchPullRequestBase } from '@/hooks/useBranchComparisonBase';
import { useBranchPullRequestRequest } from '@/hooks/useBranchPullRequestRequest';
import { hasConfigChangedGrant } from '@/lib/source-control/types';
import { useGitPanelRepositories } from '@/components/views/git/useGitPanelRepositories';
import { useCommitBox, usePerRepository } from '@/components/views/git/useCommitBox';
import { entryOf } from '@/components/views/git/workingChangeGroups';
import { workingEntryKey } from '@/components/views/git/workingEntry';
import type { GitRemote } from '@/lib/gitApi';
import { getRootBranch } from '@/lib/worktrees/worktreeStatus';
import { findWorktreeHoldingDirectory } from '@/lib/worktrees/worktreePaths';
import { generateCommitMessage as generateSessionCommitMessage, getGitWorktreeBootstrapStatus } from '@/lib/gitApi';
import { useI18n } from '@/lib/i18n';
import { BoundGitNetworkOperationError, GitOperationResultError, runBoundGitNetworkOperation, runContributorAwarePush, describeGitSyncOutcome, type GitSyncOutcome } from '@/lib/boundGitNetworkOperation';
import { useGitOperationRecovery } from '@/components/views/git/useGitOperationRecovery';
import { PendingGitOperationError } from '@/lib/source-control/git-operation-recovery';
import { useGitPublishChooser } from './git/useGitPublishChooser';
import type { ConfirmRequest } from '../../../ui/confirm-dialog';
import { useContributorDestinationChooser } from '@/components/views/git/contributorDestination';
import { applyIdentityToRepository, identityApplicability, type IdentityApplicability } from '@/lib/source-control/applyIdentity';
import { instanceSshHostsFrom, repositoryRemoteTraits, identityDisplayName, withRepositorySshHostNames } from '@/lib/source-control/identity';
import { activeAuthor, offeredAuthors } from '@/components/views/git/gitAuthors';
import { dirtySwitchPushTarget } from '@/components/views/git/dirtySwitchPushTarget';
import { createRetryStash, type RetryStash } from '@/components/views/git/retryStash';
import { toast } from '@/components/ui';
import type { useCommitCelebration } from '@/components/views/git/useCommitCelebration';

import { useUnifiedGitPanel } from './git/useUnifiedGitPanel';
import { useRepositoryRemotes } from './git/useRepositoryRemotes';

type RemoteSyncAction = 'fetch' | 'pull' | 'sync' | 'publish';

type GitHeaderActionSources = {
  runSyncAction: (action: RemoteSyncAction, remote?: GitRemote, forceChoose?: boolean) => Promise<void>;
  removeRemote: (remote: GitRemote) => void;
  checkoutBranch: (branch: string) => void;
  createBranch: (name: string) => Promise<void>;
  renameBranch: (oldName: string, newName: string) => Promise<void>;
  applyIdentity: (profile: GitIdentityProfile) => void;
  configureRepository: () => void;
  openIdentityMenu: () => void;
  openUpdateBranch: () => void;
  openReintegrateCommits: () => void;
  startReview: () => void;
  openWalkthrough: () => void;
  openPullRequest: () => void;
  selectRepository?: (directory: string) => void;
};

function useGitHeaderActions(sources: GitHeaderActionSources) {
  const runSyncAction = useStableCallback(sources.runSyncAction);
  return {
    onFetch: useStableCallback((remote: GitRemote) => void runSyncAction('fetch', remote)),
    onPull: useStableCallback((remote: GitRemote) => void runSyncAction('pull', remote)),
    onSync: useStableCallback((remote: GitRemote) => void runSyncAction('sync', remote)),
    onPublish: useStableCallback(() => void runSyncAction('publish')),
    onChooseSyncTargets: useStableCallback(() => void runSyncAction('sync', undefined, true)),
    onRemoveRemote: useStableCallback(sources.removeRemote),
    onCheckoutBranch: useStableCallback(sources.checkoutBranch),
    onCreateBranch: useStableCallback(sources.createBranch),
    onRenameBranch: useStableCallback(sources.renameBranch),
    onSelectIdentity: useStableCallback(sources.applyIdentity),
    onConfigureRepository: useStableCallback(sources.configureRepository),
    onIdentityMenuOpen: useStableCallback(sources.openIdentityMenu),
    onOpenUpdateBranch: useStableCallback(sources.openUpdateBranch),
    onOpenReintegrateCommits: useStableCallback(sources.openReintegrateCommits),
    onStartReview: useStableCallback(sources.startReview),
    onOpenWalkthrough: useStableCallback(sources.openWalkthrough),
    onOpenPullRequest: useStableCallback(sources.openPullRequest),
    onSelectRepository: useStableCallback((directory: string) => {
      sources.selectRepository?.(directory);
    }),
  };
}


type SyncAction = 'fetch' | 'pull' | 'sync' | 'publish' | null;
type BranchOperation = 'merge' | 'rebase' | null;
type HistoryBranchDivider = {
  firstBaseHash: string;
  branchName: string;
  baseName: string;
  direction: 'up' | 'down';
} | null;


type GitmojiEntry = {
  emoji: string;
  code: string;
  description: string;
};

const storedConflictSchema = z.object({
  directory: z.string(),
  conflictFiles: z.array(z.string()).optional(),
  operation: z.enum(['merge', 'rebase']).optional(),
});

const GIT_DIFF_PRIORITY_PREFETCH_LIMIT = 40;
const GIT_DIFF_PRIORITY_BASELINE_LIMIT = 20;


const KEYWORD_MAP = new Map<string, string>([
  ['feat', ':sparkles:'],
  ['feature', ':sparkles:'],
  ['fix', ':bug:'],
  ['bug', ':bug:'],
  ['hotfix', ':ambulance:'],
  ['docs', ':memo:'],
  ['documentation', ':memo:'],
  ['style', ':lipstick:'],
  ['refactor', ':recycle:'],
  ['perf', ':zap:'],
  ['performance', ':zap:'],
  ['test', ':white_check_mark:'],
  ['tests', ':white_check_mark:'],
  ['build', ':construction_worker:'],
  ['ci', ':green_heart:'],
  ['chore', ':wrench:'],
  ['revert', ':rewind:'],
  ['wip', ':construction:'],
  ['security', ':lock:'],
  ['release', ':bookmark:'],
  ['merge', ':twisted_rightwards_arrows:'],
  ['mv', ':truck:'],
  ['move', ':truck:'],
  ['rename', ':truck:'],
  ['remove', ':fire:'],
  ['delete', ':fire:'],
  ['add', ':sparkles:'],
  ['create', ':sparkles:'],
  ['implement', ':sparkles:'],
  ['update', ':recycle:'],
  ['improve', ':zap:'],
  ['optimize', ':zap:'],
  ['upgrade', ':arrow_up:'],
  ['downgrade', ':arrow_down:'],
  ['deploy', ':rocket:'],
  ['init', ':tada:'],
  ['initial', ':tada:'],
]);

const matchGitmojiFromSubject = (subject: string, gitmojis: GitmojiEntry[]): GitmojiEntry | null => {
  const lowerSubject = subject.toLowerCase();

  const conventionalRegex = /^([a-z]+)(?:\(.*\))?!?:/;
  const match = lowerSubject.match(conventionalRegex);

  if (match) {
    const type = match[1];
    const mappedCode = KEYWORD_MAP.get(type);
    if (mappedCode) {
      return gitmojis.find((g) => g.code === mappedCode) || null;
    }
  }

  const firstWord = lowerSubject.split(' ')[0];
  const mappedCode = KEYWORD_MAP.get(firstWord);
  if (mappedCode) {
    return gitmojis.find((g) => g.code === mappedCode) || null;
  }

  return null;
};

export type GitViewModelOptions = {
  isActive: boolean;
  directory: string | null;
  diffScope?: PendingDiffScope | null;
  onDiffScopeChange?: (scope: PendingDiffScope) => void;
  targetFilePath?: string | null;
  celebration: ReturnType<typeof useCommitCelebration>;
  onGenerated: () => void;
  confirm: (request: ConfirmRequest) => Promise<boolean>;
};

export function useGitViewModel({
  isActive,
  directory,
  diffScope = null,
  onDiffScopeChange,
  targetFilePath = null,
  celebration,
  onGenerated,
  confirm,
}: GitViewModelOptions) {
  const [opening, setOpening] = React.useState({ active: isActive, count: 0 });
  if (opening.active !== isActive) setOpening({ active: isActive, count: opening.count + (isActive ? 1 : 0) });
  const { t } = useI18n();
  const { git, sourceControl, runtime } = useRuntimeAPIs();
  const panelDirectory = directory;
  const draftSpace = useDraftRemoteTarget();
  const currentDirectory = panelContentDirectory(draftSpace, panelDirectory) ?? undefined;
  const contributorDestination = useContributorDestinationChooser();
  const [worktreeBootstrapSnapshot, setWorktreeBootstrapSnapshot] = React.useState<{
    directory: string;
    status: 'pending' | 'ready' | 'failed' | null;
  } | null>(null);
  const [postBootstrapRefresh, setPostBootstrapRefresh] = React.useState<{
    directory: string;
    status: 'refreshing' | 'failed';
  } | null>(null);
  const currentSessionId = useSessionUIStore((s) => s.currentSessionId);
  const newSessionDraft = useSessionUIStore((s) => s.newSessionDraft);
  const setDraftBootstrapPendingDirectory = useSessionUIStore((s) => s.setDraftBootstrapPendingDirectory);
  const worktreeMap = useSessionUIStore((s) => s.worktreeMetadata);
  const availableWorktrees = useSessionUIStore((s) => s.availableWorktrees);
  const normalizedCurrentDirectory = normalizePath(currentDirectory);
  const inferredWorktreeMetadata = React.useMemo(() => {
    if (!normalizedCurrentDirectory) {
      return undefined;
    }

    return findWorktreeHoldingDirectory(availableWorktrees, normalizedCurrentDirectory)
      ?? findWorktreeHoldingDirectory(worktreeMap.values(), normalizedCurrentDirectory);
  }, [availableWorktrees, normalizedCurrentDirectory, worktreeMap]);
  const storeWorktreeMetadata = React.useMemo(() => {
    if (currentSessionId) {
      return worktreeMap.get(currentSessionId) ?? inferredWorktreeMetadata;
    }

    if (newSessionDraft?.open) {
      return inferredWorktreeMetadata;
    }

    return undefined;
  }, [currentSessionId, inferredWorktreeMetadata, newSessionDraft?.open, worktreeMap]);

  const { profiles, globalIdentity, defaultGitIdentityId, loadProfiles, loadGlobalIdentity, loadDefaultGitIdentityId } =
    useGitIdentitiesStore(useShallow((s) => ({
      profiles: s.profiles,
      globalIdentity: s.globalIdentity,
      defaultGitIdentityId: s.defaultGitIdentityId,
      loadProfiles: s.loadProfiles,
      loadGlobalIdentity: s.loadGlobalIdentity,
      loadDefaultGitIdentityId: s.loadDefaultGitIdentityId,
    })));

  const repositoriesOwner = useProjectRepositories(currentDirectory ?? null, { visible: isActive });
  const { rootIsGitRepo, gitDirectory, nestedRepos, repositoryOptions, unreadable } = repositoriesOwner;
  const isGitRepo = useIsGitRepo(gitDirectory ?? null);
  const status = useGitStatus(gitDirectory ?? null);
  const publishChooser = useGitPublishChooser({ directory: gitDirectory, branch: status?.current, chooseContributor: contributorDestination.choose, confirm });
  const operationRecovery = useGitOperationRecovery(gitDirectory, git, sourceControl);

  const worktreeAttachment = useSessionWorktreeStore((s) =>
    currentSessionId ? s.getAttachment(currentSessionId) : undefined
  );
  const repairActions = worktreeAttachment ? getSessionWorktreeRepairActions(worktreeAttachment) : [];

  const authoritativeProjectRoot = worktreeAttachment && !worktreeAttachment.degraded && !worktreeAttachment.legacy
    ? worktreeAttachment.worktreeRoot ?? undefined
    : undefined;

  const worktreeMetadata = useDetectedWorktreeMetadata(currentDirectory, storeWorktreeMetadata, status?.current ?? undefined);
  const branches = useGitBranches(gitDirectory ?? null);
  const log = useGitLog(gitDirectory ?? null);
  const currentIdentity = useGitIdentity(gitDirectory ?? null);
  const isLoading = useGitLoadingStatus(gitDirectory ?? null);
  const {
    setActiveDirectory,
    ensureAll,
    fetchStatus,
    fetchBranches,
    fetchLog,
    fetchIdentity,
    prefetchDiffs,
    setDiff,
    bumpIndexRevision,
    ensureNestedRepos,
  } = useGitStore(useShallow((state) => ({
    setActiveDirectory: state.setActiveDirectory,
    ensureAll: state.ensureAll,
    fetchStatus: state.fetchStatus,
    fetchBranches: state.fetchBranches,
    fetchLog: state.fetchLog,
    fetchIdentity: state.fetchIdentity,
    prefetchDiffs: state.prefetchDiffs,
    setDiff: state.setDiff,
    bumpIndexRevision: state.bumpIndexRevision,
    ensureNestedRepos: state.ensureNestedRepos,
  })));
  const isMobile = useUIStore((state) => state.isMobile);
  const openContextDiff = useUIStore((state) => state.openContextDiff);
  const openContextPanelTab = useUIStore((state) => state.openContextPanelTab);
  const openContextFileAtLine = useUIStore((state) => state.openContextFileAtLine);
  const diffLayoutPreference = useUIStore((state) => state.diffLayoutPreference);
  const setDiffLayoutForAllFiles = useUIStore((state) => state.setDiffLayoutForAllFiles);
  const diffWrapLines = useUIStore((state) => state.diffWrapLines);
  const setDiffWrapLines = useUIStore((state) => state.setDiffWrapLines);
  const diffHideWhitespace = useUIStore((state) => state.diffHideWhitespace);
  const setDiffHideWhitespace = useUIStore((state) => state.setDiffHideWhitespace);
  const requestWalkthroughTarget = useWalkthroughStore((state) => state.requestTarget);
  const { files } = useRuntimeAPIs();

  const {
    activeScope,
    handleScopeChange,
    setRootRef,
    onLayout,
    isWide,
    expandedWorkingKeys,
    setExpandedWorkingKeys,
    handleToggleWorkingEntryExpanded,
    selectedWorkingEntry,
    setSelectedWorkingEntry,
    focusRequest,
    dropFocusRequest,
  } = useUnifiedGitPanel({
    isActive,
    isMobile,
    diffScope,
    onDiffScopeChange,
    targetFilePath,
  });
  const diffFileLayout = useUIStore((state) => state.diffFileLayout);
  const getWorkingLayoutForFile = React.useCallback((path: string): 'inline' | 'side-by-side' => (
    diffFileLayout[path] ?? (diffLayoutPreference === 'side-by-side' ? 'side-by-side' : 'inline')
  ), [diffFileLayout, diffLayoutPreference]);

  const [reviewDialogOpen, setReviewDialogOpen] = React.useState(false);
  const [unreviewedOnly, setUnreviewedOnly] = React.useState(false);
  const closeReviewDialog = React.useCallback(() => setReviewDialogOpen(false), []);
  const { submitting: reviewFlowSubmitting, start: handleStartReviewFlow } = useReviewFlowStart(
    currentSessionId,
    currentDirectory ?? null,
    closeReviewDialog,
  );
  const { count: lastTurnCount } = useLastTurnDiff(currentSessionId, currentDirectory ?? undefined, {
    enabled: isActive && activeScope === 'working',
    live: true,
  });
  const [, setComparisonRetryRevision] = React.useState(0);
  const {
    handleHeaderLayoutChange,
    openingEditor,
    handleOpenInEditor: openEditorAtWorking,
  } = useDiffViewEditor({
    setDiffLayoutForAllFiles,
    rootDirectory: currentDirectory,
    effectiveDirectory: gitDirectory ?? currentDirectory,
    git,
    activeDiffStaged: false,
    setDiff,
    files,
    openContextFileAtLine,
    setComparisonRetryRevision,
  });
  const binding = useRepositoryBinding(gitDirectory, sourceControl, isActive);
  const remotesApiBaseUrl = getRuntimeApiBaseUrl();
  const remotesScope = React.useMemo(() => {
    const isRuntimeCurrent = captureRuntimeInstance();
    return {
      directory: binding.scope.directory && isGitRepo === true ? binding.scope.directory : null,
      isRuntimeCurrent: () => isRuntimeCurrent() && getRuntimeApiBaseUrl() === remotesApiBaseUrl,
    };
  }, [binding.scope, currentDirectory, git, isGitRepo, remotesApiBaseUrl]);
  const { remotes, refreshRemotes } = useRepositoryRemotes(remotesScope, git);
  const prChangeRequestTerm = useChangeRequestTerm(binding.contexts[0]?.provider);
  const [isRepositoryConfigurationOpen, setRepositoryConfigurationOpen] = React.useState(false);
  const identityAttention = React.useMemo(() => {
    const read = binding.read;
    if (!read?.binding || binding.status !== 'ready' || read.binding.state === 'bound') return null;
    return hasConfigChangedGrant(read.binding)
      ? t('gitView.identity.configChanged')
      : t('gitView.context.needsAttention');
  }, [binding.read, binding.status, t]);
  const bindingRemoteName = binding.read?.binding?.remotes[0]?.name
    ?? binding.read?.repository.remotes.find((remote) => remote.name === 'origin')?.name
    ?? binding.read?.repository.remotes[0]?.name
    ?? '';
  const sourceControlIdentities = useSourceControlAuthStore((state) => state.identities);
  const sourceControlProviders = useSourceControlProviders();
  const instanceSshHosts = React.useMemo(() => instanceSshHostsFrom(sourceControlIdentities), [sourceControlIdentities]);
  const identityApplicabilityOf = React.useCallback((identity: GitIdentityProfile): IdentityApplicability => {
    const remote = binding.read?.repository.remotes.find((entry) => entry.name === bindingRemoteName);
    return remote ? identityApplicability(identity, repositoryRemoteTraits(remote), instanceSshHosts) : { applicable: true };
  }, [binding.read, bindingRemoteName, instanceSshHosts]);
  const sourceControlAuthEntries = useSourceControlAuthStore((state) => state.entries);
  const refreshIdentityAccounts = useSourceControlAuthStore((state) => state.refreshIdentityAccounts);
  const beginActiveSourceControlContextsLoad = useGitHubPrStatusStore((state) => state.beginActiveContextsLoad);
  const commitActiveSourceControlContexts = useGitHubPrStatusStore((state) => state.commitActiveContexts);
  const releaseActiveSourceControlContexts = useGitHubPrStatusStore((state) => state.releaseActiveContexts);
  const sourceControlContextsOwnerId = React.useId();
  React.useEffect(() => {
    if (!isActive || !currentDirectory) return;
    const capturedRuntimeKey = binding.scope.runtimeKey;
    const contextRequestId = beginActiveSourceControlContextsLoad(
      capturedRuntimeKey,
      currentDirectory,
      sourceControlContextsOwnerId,
    );
    commitActiveSourceControlContexts(
      capturedRuntimeKey, currentDirectory, sourceControlContextsOwnerId, contextRequestId,
      binding.contexts.filter((context) => getSourceControlReadContextAuthState(
        sourceControlAuthEntries[getSourceControlAuthKey(context)], context,
      ).connected),
    );
    return () => {
      releaseActiveSourceControlContexts(capturedRuntimeKey, currentDirectory, sourceControlContextsOwnerId);
    };
  }, [beginActiveSourceControlContextsLoad, binding.contexts, binding.scope.runtimeKey, commitActiveSourceControlContexts, currentDirectory, isActive, releaseActiveSourceControlContexts, sourceControlAuthEntries, sourceControlContextsOwnerId]);
  const prReadContext = binding.contexts[0] ?? null;

  const prStatusBranch = status?.current ?? null;
  const prChipStatus = useGitHubPrStatusStore((state) => {
    if (!prStatusBranch || !prReadContext || !getSourceControlReadContextAuthState(
      sourceControlAuthEntries[getSourceControlAuthKey(prReadContext)], prReadContext,
    ).connected) {
      return null;
    }
    return getFreshestSourceControlStatusForBranch(state.entries, prReadContext, prStatusBranch);
  });
  const navigateToDiff = useUIStore((state) => state.navigateToDiff);

  const mountedRef = React.useRef(true);
  React.useEffect(() => () => { mountedRef.current = false; }, []);

  React.useEffect(() => {
    if (!isActive) return;
    if (!currentDirectory) {
      setWorktreeBootstrapSnapshot(null);
      return;
    }

    const bootstrapDirectory = normalizePath(currentDirectory) ?? currentDirectory;
    const observe = (status: 'pending' | 'ready' | 'failed' | null) => setWorktreeBootstrapSnapshot((previous) => (
      previous?.directory === bootstrapDirectory && previous.status === status ? previous : { directory: bootstrapDirectory, status }
    ));
    setWorktreeBootstrapSnapshot((previous) => (
      previous?.directory === bootstrapDirectory ? previous : { directory: bootstrapDirectory, status: null }
    ));

    let cancelled = false;
    let timeoutId: number | null = null;

    const poll = async () => {
      try {
        const next = await getGitWorktreeBootstrapStatus(currentDirectory);
        if (cancelled) {
          return;
        }
        observe(next.status);
        if (next.status === 'pending') {
          timeoutId = window.setTimeout(() => {
            void poll();
          }, 500);
        }
      } catch {
        if (!cancelled) observe(null);
      }
    };

    void poll();

    return () => {
      cancelled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [isActive, currentDirectory]);

  const normalizedDraftBootstrapPendingDirectory = normalizePath(newSessionDraft?.bootstrapPendingDirectory ?? null);
  const isDraftBootstrapPendingForCurrentDirectory = Boolean(
    currentDirectory && normalizedDraftBootstrapPendingDirectory && normalizedDraftBootstrapPendingDirectory === normalizePath(currentDirectory)
  );
  const sharedWorktreeBootstrapPending = useWorktreeBootstrapPending(currentDirectory ?? null);
  const normalizedCurrentBootstrapDirectory = normalizePath(currentDirectory);
  const observedWorktreeBootstrapStatus = worktreeBootstrapSnapshot?.directory === normalizedCurrentBootstrapDirectory
    ? worktreeBootstrapSnapshot.status
    : null;
  const isPendingWorktreeSetup = Boolean(
    currentDirectory
      && (
        sharedWorktreeBootstrapPending
        || observedWorktreeBootstrapStatus === 'pending'
        || (isDraftBootstrapPendingForCurrentDirectory && newSessionDraft?.pendingWorktreeRequestId)
      )
  );
  const isPostBootstrapRefreshForCurrentDirectory = Boolean(
    normalizedCurrentBootstrapDirectory
      && postBootstrapRefresh?.directory === normalizedCurrentBootstrapDirectory
  );

  React.useEffect(() => {
    if (!normalizedCurrentBootstrapDirectory) return;

    if (observedWorktreeBootstrapStatus === 'failed') {
      setDraftBootstrapPendingDirectory(null);
      setPostBootstrapRefresh((current) => (
        current?.directory === normalizedCurrentBootstrapDirectory ? null : current
      ));
      return;
    }

    if (isPendingWorktreeSetup) {
      setPostBootstrapRefresh((current) => (
        current?.directory === normalizedCurrentBootstrapDirectory && current.status === 'refreshing'
          ? current
          : { directory: normalizedCurrentBootstrapDirectory, status: 'refreshing' }
      ));
      return;
    }

    if (
      postBootstrapRefresh?.directory !== normalizedCurrentBootstrapDirectory
      || postBootstrapRefresh.status !== 'refreshing'
      || !gitDirectory
      || !git
    ) {
      return;
    }

    let cancelled = false;
    void fetchStatus(gitDirectory, git, {
      force: true,
      silent: true,
      throwOnError: true,
    }).then(() => {
      if (cancelled) return;
      setPostBootstrapRefresh((current) => (
        current?.directory === normalizedCurrentBootstrapDirectory ? null : current
      ));
    }).catch(() => {
      if (cancelled) return;
      setPostBootstrapRefresh((current) => (
        current?.directory === normalizedCurrentBootstrapDirectory
          ? { ...current, status: 'failed' }
          : current
      ));
    });

    return () => {
      cancelled = true;
    };
  }, [fetchStatus, git, gitDirectory, isPendingWorktreeSetup, normalizedCurrentBootstrapDirectory, observedWorktreeBootstrapStatus, postBootstrapRefresh, setDraftBootstrapPendingDirectory]);

  const shouldHideGitState = isPendingWorktreeSetup || isPostBootstrapRefreshForCurrentDirectory;
  const postBootstrapRefreshFailed = isPostBootstrapRefreshForCurrentDirectory
    && postBootstrapRefresh?.status === 'failed';

  const settingsGitmojiEnabled = useConfigStore((state) => state.settingsGitmojiEnabled);
  const [rootBranchHint, setRootBranchHint] = React.useState<string | null>(null);
  const { gitmojis: gitmojiEmojis } = useGitmojiList(settingsGitmojiEnabled);

  React.useEffect(() => {
    const projectRoot = authoritativeProjectRoot || worktreeMetadata?.projectDirectory;
    if (!projectRoot) {
      setRootBranchHint(null);
      return;
    }

    let cancelled = false;
    void getRootBranch(projectRoot)
      .then((branch) => {
        if (cancelled) return;
        const normalized = branch.trim();
        setRootBranchHint(normalized && normalized !== 'HEAD' ? normalized : null);
      })
      .catch(() => {
        if (!cancelled) {
          setRootBranchHint(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authoritativeProjectRoot, worktreeMetadata?.projectDirectory]);

  const [visibleChangePaths] = React.useState<string[]>([]);
  const [isGitmojiPickerOpen, setIsGitmojiPickerOpen] = React.useState(false);
  const [syncActionIn, setSyncActionIn] = usePerRepository<Exclude<SyncAction, null>>();
  const syncAction = syncActionIn(gitDirectory);
  const [isStashesDialogOpen, setIsStashesDialogOpen] = React.useState(false);
  const logMaxCountLocal = 25;
  const [isSettingIdentity, setIsSettingIdentity] = React.useState(false);
  const commitCelebration = celebration;

  const autoAppliedDefaultRef = React.useRef<Map<string, string>>(new Map());
  const identityApplyCountRef = React.useRef(0);

  const beginIdentityApply = React.useCallback(() => {
    identityApplyCountRef.current += 1;
    if (mountedRef.current) {
      setIsSettingIdentity(true);
    }
  }, []);

  const endIdentityApply = React.useCallback(() => {
    identityApplyCountRef.current = Math.max(0, identityApplyCountRef.current - 1);
    if (mountedRef.current && identityApplyCountRef.current === 0) {
      setIsSettingIdentity(false);
    }
  }, []);

  const handleViewChangeDiff = React.useCallback((path: string, staged: boolean) => {
    if (panelDirectory && !isMobile) {
      openContextDiff(panelDirectory, path, staged);
      return;
    }
    navigateToDiff(path, staged);
  }, [panelDirectory, isMobile, navigateToDiff, openContextDiff]);
  const {
    changeGroups, listing: repositoryListing, contentRevisionOf, diffStatsOf: workingDiffStatsOf, selectEntry: selectWorkingEntry,
    revealEntry: revealWorkingEntry, activateRepository: selectHeaderRepository, describeResult, picksByHand, pickerRepositories, allRepositoryDirectories, showAllRepositories, setShowAllRepositories,
    revertAll: handleRevertAll, revertDirectory: handleRevertDirectory, revertPaths, hasPendingIndexMutation: hasPendingIndexMutationIn,
    activeName: activeRepositoryName, headerName: headerRepositoryName,
  } = useGitPanelRepositories({
    owner: repositoriesOwner, root: currentDirectory ?? null, visible: isActive,
    onViewDiff: handleViewChangeDiff, setSelectedEntry: setSelectedWorkingEntry, onChoice: dropFocusRequest,
  });
  const [integrateRefreshKey, setIntegrateRefreshKey] = React.useState(0);
  const hasPendingIndexMutation = hasPendingIndexMutationIn(gitDirectory);

  const scrollActionPanelToBottom = onGenerated;

  const repoRootForIntegrate = authoritativeProjectRoot || worktreeMetadata?.projectDirectory || null;
  const sourceBranchForIntegrate = status?.current || null;
  const shouldShowIntegrateCommits = React.useMemo(() => {
    const tracking = status?.tracking;
    if (!tracking) return true;
    return tracking.startsWith('origin/');
  }, [status?.tracking]);
  const [historyBranchDivider, setHistoryBranchDivider] = React.useState<HistoryBranchDivider>(null);
  const [gitmojiSearch, setGitmojiSearch] = React.useState('');

  const [isUpdateBranchDialogOpen, setIsUpdateBranchDialogOpen] = React.useState(false);
  const [isIntegrateCommitsDialogOpen, setIsIntegrateCommitsDialogOpen] = React.useState(false);
  const [removingRemoteName, setRemovingRemoteName] = React.useState<string | null>(null);
  const [branchOperation, setBranchOperation] = React.useState<BranchOperation>(null);
  const [operationLogs, setOperationLogs] = React.useState<OperationLogEntry[]>([]);
  const [conflictDialogOpen, setConflictDialogOpen] = React.useState(false);
  const [conflict, setConflict] = React.useState<{ directory: string; files: string[]; operation: 'merge' | 'rebase' }>({ directory: '', files: [], operation: 'merge' });

  const conflictStorageKey = React.useMemo(() => {
    if (!currentSessionId) return null;
    return `openchamber.conflict:${currentSessionId}`;
  }, [currentSessionId]);

  const persistConflictState = React.useCallback((
    directory: string,
    files: string[],
    operation: 'merge' | 'rebase'
  ) => {
    if (!conflictStorageKey) return;
    const payload = { directory, conflictFiles: files, operation };
    window.localStorage.setItem(conflictStorageKey, JSON.stringify(payload));
  }, [conflictStorageKey]);

  const clearConflictState = React.useCallback(() => {
    if (!conflictStorageKey) return;
    window.localStorage.removeItem(conflictStorageKey);
  }, [conflictStorageKey]);

  const openConflictDialog = React.useCallback((files: string[], operation: 'merge' | 'rebase') => {
    if (!gitDirectory) return;
    setConflict({ directory: gitDirectory, files, operation });
    setConflictDialogOpen(true);
    persistConflictState(gitDirectory, files, operation);
  }, [gitDirectory, persistConflictState]);

  React.useEffect(() => {
    if (!conflictStorageKey || !gitDirectory) return;

    const raw = window.localStorage.getItem(conflictStorageKey);
    if (!raw) return;

    try {
      const parsed = storedConflictSchema.parse(JSON.parse(raw));

      if (parsed.directory !== gitDirectory) {
        window.localStorage.removeItem(conflictStorageKey);
        return;
      }

      setConflict({ directory: gitDirectory, files: parsed.conflictFiles ?? [], operation: parsed.operation ?? 'merge' });
      setConflictDialogOpen(true);
    } catch {
      window.localStorage.removeItem(conflictStorageKey);
    }
  }, [conflictStorageKey, gitDirectory]);
  const [stashDialogOpen, setStashDialogOpen] = React.useState(false);
  const [pendingDirtySwitchBranch, setPendingDirtySwitchBranch] = React.useState<string | null>(null);
  const [stashRetry, setStashRetry] = React.useState<{ directory: string; operation: 'merge' | 'rebase'; branch: string; label: string }>({ directory: '', operation: 'merge', branch: '', label: '' });

  const handleCopyCommitHash = React.useCallback((hash: string) => {
    void copyTextToClipboard(hash).then((result) => {
      if (result.ok) {
        toast.success(t('gitView.toast.commitHashCopied'));
        return;
      }
      toast.error(t('gitView.toast.copyFailed'));
    });
  }, [t]);

  React.useEffect(() => {
    if (!isActive) return;
    loadProfiles();
    loadGlobalIdentity();
    loadDefaultGitIdentityId();
  }, [isActive, loadProfiles, loadGlobalIdentity, loadDefaultGitIdentityId]);

  React.useEffect(() => {
    if (!isActive) return;
    if (currentDirectory && gitDirectory) {
      setActiveDirectory(currentDirectory);
      void ensureAll(gitDirectory, git);
    }
  }, [isActive, currentDirectory, gitDirectory, setActiveDirectory, ensureAll, git]);

  const refreshStatusAndBranches = React.useCallback(
    async (showErrors = true) => {
      if (!gitDirectory) return;

      try {
        await Promise.all([
          fetchStatus(gitDirectory, git),
          fetchBranches(gitDirectory, git),
        ]);
      } catch (err) {
        if (showErrors) {
          const message =
            err instanceof Error ? err.message : t('gitView.toast.refreshRepositoryFailed');
          toast.error(message);
        }
      }
    },
    [gitDirectory, git, fetchStatus, fetchBranches, t]
  );

  const refreshLog = React.useCallback(async () => {
    if (!gitDirectory) return;
    await fetchLog(gitDirectory, git, logMaxCountLocal);
  }, [gitDirectory, git, fetchLog, logMaxCountLocal]);

  const refreshAfterGitAction = React.useCallback(async (onBackgroundSettled?: () => void, options?: { force?: boolean }) => {
    if (!gitDirectory) return;
    const background = Promise.allSettled([fetchBranches(gitDirectory, git), refreshLog()]);
    if (onBackgroundSettled) void background.then(onBackgroundSettled);
    await fetchStatus(gitDirectory, git, options?.force ? { force: true } : undefined).catch(() => undefined);
  }, [gitDirectory, git, fetchBranches, fetchStatus, refreshLog]);

  const refreshIdentity = React.useCallback(async () => {
    if (!gitDirectory) return;
    await fetchIdentity(gitDirectory, git);
  }, [gitDirectory, git, fetchIdentity]);

  React.useEffect(() => {
    if (!isActive) return;
    if (!gitDirectory) return;
    if (!git?.hasLocalIdentity) return;
    if (isGitRepo !== true) return;

    const defaultId = defaultGitIdentityId?.trim() ?? '';
    if (!defaultId || defaultId === 'global') return;

    const runtimeKey = getRuntimeKey();
    const attemptKey = JSON.stringify([runtimeKey, gitDirectory]);
    const previousAttempt = autoAppliedDefaultRef.current.get(attemptKey);
    if (previousAttempt === defaultId) return;

    let cancelled = false;
    let started = false;

    const run = async () => {
      try {
        const hasLocal = await git.hasLocalIdentity?.(gitDirectory);
        if (cancelled || getRuntimeKey() !== runtimeKey) return;
        if (hasLocal === true) return;

        if (git.setGitIdentity) {
          beginIdentityApply();
          started = true;
          await git.setGitIdentity(gitDirectory, defaultId);
          if (cancelled || getRuntimeKey() !== runtimeKey) return;
          autoAppliedDefaultRef.current.set(attemptKey, defaultId);
        }
        await refreshIdentity();
      } catch (error) {
        if (!cancelled && getRuntimeKey() === runtimeKey) {
          console.warn('Failed to auto-apply default git identity:', error);
        }
      } finally {
        if (started) endIdentityApply();
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [isActive, beginIdentityApply, gitDirectory, defaultGitIdentityId, endIdentityApply, git, isGitRepo, refreshIdentity]);

  const activeRepositoryFiles = repositoriesOwner.active?.directory === gitDirectory ? repositoriesOwner.active.files : status?.files;
  const changeEntries = React.useMemo(() => (
    [...(activeRepositoryFiles ?? [])].sort((a, b) => a.path.localeCompare(b.path))
  ), [activeRepositoryFiles]);

  const stagedChangeEntries = React.useMemo(
    () => changeEntries.filter(isStagedStatusFile),
    [changeEntries]
  );

  React.useEffect(() => {
    if (!isActive || !gitDirectory || changeEntries.length === 0) {
      return;
    }

    const orderedPaths: string[] = [];
    const seen = new Set<string>();

    const pushPath = (path: string) => {
      if (!path || seen.has(path)) {
        return;
      }
      seen.add(path);
      orderedPaths.push(path);
    };

    stagedChangeEntries.forEach((entry) => pushPath(entry.path));
    visibleChangePaths.forEach(pushPath);
    changeEntries.slice(0, GIT_DIFF_PRIORITY_BASELINE_LIMIT).forEach((entry) => pushPath(entry.path));

    if (orderedPaths.length === 0) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void prefetchDiffs(gitDirectory, git, orderedPaths, { maxFiles: GIT_DIFF_PRIORITY_PREFETCH_LIMIT });
    }, 120);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [isActive, changeEntries, gitDirectory, git, prefetchDiffs, stagedChangeEntries, visibleChangePaths]);

  const handleSyncAction = async (action: Exclude<SyncAction, null>, remote?: GitRemote, forceChoose = false) => {
    if (!gitDirectory) return;
    const recovery = operationRecovery.start();
    if (!recovery) return;
    setSyncActionIn(gitDirectory, action);
    const named = (message: string) => describeResult(gitDirectory, message);
    const actionLabel = t(action === 'fetch' ? 'gitView.sync.fetch' : action === 'pull' ? 'gitView.sync.pull' : action === 'publish' ? 'gitView.publish.title' : 'gitView.sync.syncChanges');
    let syncOutcome: GitSyncOutcome | null = null;

    try {
      if (action === 'sync' || action === 'publish') {
        const execute = await publishChooser.prepare(action === 'publish' ? 'push' : 'sync', { forceChoose, onOperation: recovery.onOperation });
        syncOutcome = describeGitSyncOutcome(await execute());
      } else if (remote && status) {
        await runBoundGitNetworkOperation({
          action, directory: gitDirectory, remoteName: remote.name, status, sourceControl, git, onOperation: recovery.onOperation,
        });
      } else {
        throw new BoundGitNetworkOperationError('tracking-required');
      }

      if (!recovery.sameRuntime()) return;
      if (action === 'fetch' && remote) {
        toast.success(named(t('gitView.toast.fetchedFromRemote', { name: remote.name })));
      } else if (action === 'pull' && remote) {
        toast.success(named(t('gitView.toast.pulledFromRemote', { name: remote.name })));
      } else if (action === 'sync') {
        toast.success(named(syncOutcome?.kind === 'up-to-date'
          ? t('gitView.toast.alreadyUpToDate')
          : syncOutcome?.kind === 'pulled'
            ? t('gitView.toast.pulledFromRemote', { name: syncOutcome.remoteName })
            : syncOutcome?.kind === 'pushed'
              ? t('gitView.toast.pushedToUpstream', { name: syncOutcome.remoteName })
              : t('gitView.toast.syncedChanges')));
      } else if (action === 'publish') {
        toast.success(named(t('gitView.publish.succeeded')));
      }

      await refreshAfterGitAction();
    } catch (err) {
      if (err instanceof GitOperationResultError || err instanceof PendingGitOperationError) {
        if (err instanceof GitOperationResultError && err.read.availability === 'available') {
          toast.error(named(t('gitView.toast.syncActionFailed', { action: actionLabel })), { description: err.message || undefined });
        }
        if (recovery.sameRuntime()) await refreshAfterGitAction();
        if (recovery.isCurrent() && err instanceof GitOperationResultError && err.read.availability === 'available'
          && err.read.operation.state === 'conflicted' && err.read.operation.error.code === 'CONFLICT') {
          const afterConflict = await git.getGitStatus(gitDirectory).catch(() => null);
          const files = (afterConflict?.files ?? []).filter(isConflictedStatusFile).map((file) => file.path);
          if (files.length > 0) openConflictDialog(files, 'merge');
        }
        return;
      }
      if (err instanceof BoundGitNetworkOperationError && err.code === 'stale-runtime') return;
      if (err instanceof BoundGitNetworkOperationError && publishChooser.errorMessage(err)) {
        toast.info(named(publishChooser.errorMessage(err) ?? ''));
        await refreshAfterGitAction();
        return;
      }
      await refreshAfterGitAction();
      const message =
        err instanceof BoundGitNetworkOperationError
          ? err.code === 'contributor-publish-cancelled-after-update'
            ? t('gitView.toast.contributorPublishCancelledAfterUpdate')
            : err.code === 'contributor-publish-cancelled'
              ? t('gitView.toast.contributorPublishCancelled')
              : t('gitView.toast.syncActionFailed', { action: actionLabel })
          : err instanceof Error
          ? gitRequestErrorMessage(err, t)
          : t('gitView.toast.syncActionFailed', { action: actionLabel });
      toast.error(named(message));
    } finally {
      recovery.finish();
      setSyncActionIn(gitDirectory, null);
    }
  };

  const handleRemoveRemote = React.useCallback(async (remote: GitRemote) => {
    if (!gitDirectory) return;

    const remoteName = remote.name.trim();
    if (!remoteName) {
      toast.error(t('gitView.toast.remoteNameRequired'));
      return;
    }
    if (remoteName === 'origin') {
      toast.error(t('gitView.toast.cannotRemoveOriginRemote'));
      return;
    }

    setRemovingRemoteName(remoteName);
    try {
      await git.removeRemote(gitDirectory, { remote: remoteName });
      toast.success(t('gitView.toast.removedRemote', { name: remoteName }));
      await Promise.all([
        refreshStatusAndBranches(false),
        refreshRemotes(),
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : `Failed to remove ${remoteName}`;
      toast.error(message);
    } finally {
      setRemovingRemoteName(null);
    }
  }, [gitDirectory, git, refreshRemotes, refreshStatusAndBranches, t]);

  const subjectWithGitmoji = React.useCallback((subject: string): string => {
    const match = subject && settingsGitmojiEnabled && gitmojiEmojis.length > 0 ? matchGitmojiFromSubject(subject, gitmojiEmojis) : null;
    return match && !subject.startsWith(match.code) && !subject.startsWith(match.emoji) ? `${match.code} ${subject}` : subject;
  }, [gitmojiEmojis, settingsGitmojiEnabled]);
  const {
    commitMessage, setCommitMessage, generatedHighlights, clearGeneratedHighlights, commitAction, isGeneratingMessage,
    commit: handleCommit, generate: handleGenerateCommitMessage,
  } = useCommitBox({
    directory: gitDirectory,
    stagedPaths: stagedChangeEntries.map((file) => file.path),
    logMaxCount: logMaxCountLocal,
    recovery: operationRecovery,
    publish: publishChooser,
    celebration: commitCelebration,
    subjectFor: subjectWithGitmoji,
    describeResult,
    setPublishing: (directory, publishing) => setSyncActionIn(directory, publishing ? 'publish' : null),
    onCommitted: () => setIntegrateRefreshKey((v) => v + 1),
    onGenerated: scrollActionPanelToBottom,
  });

  const handleCreateBranch = async (branchName: string) => {
    if (!gitDirectory || !status) return;

    const blockingReasons = getMutationBlockingReasons(worktreeAttachment);
    if (blockingReasons.length > 0) {
      toast.error(t('gitView.toast.cannotCreateBranch', { reason: formatGitMutationBlockingReason(blockingReasons[0]) }));
      return;
    }

    const checkoutBase = status.current ?? null;

    try {
      await git.createBranch(gitDirectory, branchName, checkoutBase ?? 'HEAD');
      toast.success(t('gitView.toast.createdBranch', { name: branchName }));

      if (!git.checkoutBranch) throw new Error('Branch checkout is unavailable on this runtime');
      await git.checkoutBranch(gitDirectory, branchName);

      await refreshStatusAndBranches();
      await refreshLog();
    } catch (err) {
      if (err instanceof BoundGitNetworkOperationError && err.code === 'stale-runtime') return;
      const message = err instanceof Error ? err.message : t('gitView.toast.createBranchFailed');
      toast.error(message);
      throw err;
    }
  };

  const handleRenameBranch = async (oldName: string, newName: string) => {
    if (!gitDirectory) return;

    const blockingReasons = getMutationBlockingReasons(worktreeAttachment);
    if (blockingReasons.length > 0) {
      toast.error(t('gitView.toast.cannotRenameBranch', { reason: formatGitMutationBlockingReason(blockingReasons[0]) }));
      return;
    }

    try {
      await git.renameBranch(gitDirectory, oldName, newName);
      toast.success(t('gitView.toast.renamedBranch', { oldName, newName }));
      await refreshStatusAndBranches();
      await refreshLog();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t('gitView.toast.renameBranchFailed', { oldName, newName });
      toast.error(message);
    }
  };

  const handleCheckoutBranch = async (branch: string) => {
    if (!gitDirectory) return;

    const blockingReasons = getMutationBlockingReasons(worktreeAttachment);
    if (blockingReasons.length > 0) {
      toast.error(t('gitView.toast.cannotCheckout', { reason: formatGitMutationBlockingReason(blockingReasons[0]) }));
      return;
    }

    const normalized = branch.replace(/^remotes\//, '');

    if (status?.current === normalized) {
      return;
    }

    if ((status?.files?.length ?? 0) > 0) {
      setPendingDirtySwitchBranch(normalized);
      return;
    }

    await performCheckout(normalized);
  };

  const performCheckout = async (branch: string) => {
    if (!gitDirectory) return;
    const normalized = branch;
    try {
      if (!git.checkoutBranch) throw new Error('Branch checkout is unavailable on this runtime');
      const result = await git.checkoutBranch(gitDirectory, normalized);
      toast.success(t('gitView.toast.checkedOut', { name: result?.branch || normalized }));
      await refreshStatusAndBranches();
      await refreshLog();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('gitView.toast.checkoutFailed', { name: normalized }));
      void fetchBranches(gitDirectory, git);
    }
  };

  const handleApplyIdentity = async (profile: GitIdentityProfile) => {
    if (!gitDirectory) return;
    const runtimeKey = getRuntimeKey();
    beginIdentityApply();

    try {
      const outcome = await applyIdentityToRepository(
        { directory: gitDirectory, identity: profile, remoteName: bindingRemoteName || null },
        { git, sourceControl },
      );
      if (getRuntimeKey() !== runtimeKey) return;
      if (outcome.status === 'failed') toast.error(t('gitView.toast.applyIdentityFailed'));
      else toast.success(t('gitView.toast.appliedIdentity', { name: identityDisplayName(profile, t) }));
      await refreshIdentity();
    } catch (err) {
      if (getRuntimeKey() !== runtimeKey) return;
      const message = err instanceof Error ? err.message : t('gitView.toast.applyIdentityFailed');
      toast.error(message);
    } finally {
      endIdentityApply();
    }
  };

  const localBranches = React.useMemo(() => {
    if (!branches?.all) return [];
    return branches.all
      .filter((branchName: string) => !branchName.startsWith('remotes/'))
      .sort();
  }, [branches]);

  const remoteBranches = React.useMemo(() => {
    if (!branches?.all) return [];
    return branches.all
      .filter((branchName: string) => branchName.startsWith('remotes/'))
      .map((branchName: string) => branchName.replace(/^remotes\//, ''))
      .sort();
  }, [branches]);


  const branchIntegrationRemoteBranches = React.useMemo<BranchIntegrationRemoteBranch[]>(() => {
    return createRemoteBranchIntegrationTargets(remotes.map((remote) => remote.name), remoteBranches);
  }, [remotes, remoteBranches]);

  const currentBranch = status?.current ?? null;

  const defaultBranch = React.useMemo(() => {
    const primaryRemote = binding.contexts[0]?.primaryRemote;
    return primaryRemote ? branches?.defaultBranches?.[primaryRemote] : undefined;
  }, [binding.contexts, branches]);

  const derivedBaseBranch = React.useMemo(() => deriveBaseBranch({
    remoteNames: new Set(binding.contexts[0]?.primaryRemote ? [binding.contexts[0].primaryRemote] : []),
    knownRemoteNames: new Set(binding.read?.repository.remotes.map((remote) => remote.name) ?? []),
    localBranches,
    worktreeCreatedFromBranch: worktreeMetadata?.createdFromBranch,
    rootBranchHint,
    defaultBranch,
    headBranch: currentBranch,
    fallbackToConventional: false,
  }), [
    currentBranch,
    defaultBranch,
    binding.contexts,
    localBranches,
    binding.read,
    rootBranchHint,
    worktreeMetadata?.createdFromBranch,
  ]);
  const baseBranch = useBranchPullRequestBase(gitDirectory ?? null, currentBranch, isActive, binding, branches, derivedBaseBranch);
  const defaultTargetBranch = baseBranch || currentBranch || 'HEAD';
  useBranchPullRequestRequest(isActive ? gitDirectory ?? null : null, isActive ? currentBranch : null, binding);

  const updateTargetBranch = React.useMemo(() => {
    const primaryRemote = binding.contexts[0]?.primaryRemote;
    const remoteCandidate = primaryRemote ? `${primaryRemote}/${baseBranch}` : null;
    return remoteCandidate && remoteBranches.includes(remoteCandidate) ? remoteCandidate : baseBranch;
  }, [baseBranch, binding.contexts, remoteBranches]);

  const connectedAccountIds = useConnectedAccountIds();
  const availableIdentities = React.useMemo(
    () => offeredAuthors(profiles, globalIdentity, connectedAccountIds),
    [profiles, globalIdentity, connectedAccountIds],
  );

  const boundAccountId = binding.read
    ? binding.read.binding?.providers.find((provider) => provider.readiness === 'ready')?.accountId ?? null
    : undefined;
  const activeIdentityProfile = React.useMemo(
    () => activeAuthor(profiles, globalIdentity, currentIdentity, boundAccountId),
    [boundAccountId, currentIdentity, profiles, globalIdentity],
  );

  const stagedCount = stagedChangeEntries.length;
  const isBusy = isLoading || syncAction !== null || commitAction !== null;
  const canShowIntegrateCommitsSection = Boolean(
    worktreeMetadata && repoRootForIntegrate && sourceBranchForIntegrate && shouldShowIntegrateCommits
  );
  const canShowBranchWorkflows = Boolean(currentBranch);
  const integrateConflicts = useIntegrateConflicts(gitDirectory, isGitRepo === true);
  const integrateCommitsProps =
    canShowIntegrateCommitsSection && repoRootForIntegrate && sourceBranchForIntegrate && worktreeMetadata
      ? {
          repoRoot: repoRootForIntegrate,
          sourceBranch: sourceBranchForIntegrate,
          worktreeMetadata,
        }
      : null;

  React.useEffect(() => {
    if (!gitDirectory || !git || !log?.all?.length || !currentBranch || !baseBranch || currentBranch === baseBranch) {
      setHistoryBranchDivider(null);
      return;
    }

    let cancelled = false;

    const resolveBranchDivider = async () => {
      try {
        if (!git.getGitLog) return;
        const branchOnlyLog = await git.getGitLog(gitDirectory, {
          from: baseBranch,
          to: 'HEAD',
          maxCount: logMaxCountLocal,
        });

        if (cancelled) {
          return;
        }

        const branchHashes = new Set(
          (branchOnlyLog?.all ?? [])
            .map((entry) => entry.hash)
            .filter((hash) => hash.length > 0)
        );

        if (branchHashes.size === 0) {
          setHistoryBranchDivider(null);
          return;
        }

        const firstBase = log.all.find((entry) => !branchHashes.has(entry.hash));
        if (!firstBase) {
          setHistoryBranchDivider(null);
          return;
        }

        setHistoryBranchDivider({
          firstBaseHash: firstBase.hash,
          branchName: currentBranch,
          baseName: baseBranch,
          direction: 'up',
        });
      } catch {
        if (!cancelled) {
          setHistoryBranchDivider(null);
        }
      }
    };

    void resolveBranchDivider();

    return () => {
      cancelled = true;
    };
  }, [baseBranch, currentBranch, gitDirectory, git, log, logMaxCountLocal]);


  const openStashes = React.useCallback(() => setIsStashesDialogOpen(true), []);

  const handleInsertHighlights = React.useCallback((sourceHighlights: string[]) => {
    if (sourceHighlights.length === 0) return;
    const normalizedHighlights = sourceHighlights
      .map((text) => text.trim())
      .filter(Boolean);
    if (normalizedHighlights.length === 0) {
      clearGeneratedHighlights();
      return;
    }
    setCommitMessage((current) => {
      const base = current.trim();
      const separator = base.length > 0 ? '\n\n' : '';
      return `${base}${separator}${normalizedHighlights.join('\n')}`.trim();
    });
    clearGeneratedHighlights();
  }, [clearGeneratedHighlights, setCommitMessage]);

  const handleSelectGitmoji = React.useCallback((emoji: string, code: string) => {
    const token = code || emoji;
    setCommitMessage((current) => {
      const trimmed = current.trimStart();
      if (trimmed.startsWith(emoji) || (code && trimmed.startsWith(code))) {
        return current;
      }
      const prefix = token.endsWith(' ') ? token : `${token} `;
      return `${prefix}${current}`.trimStart();
    });
    setGitmojiSearch('');
    setIsGitmojiPickerOpen(false);
  }, [setCommitMessage]);



  const isUncommittedChangesError = React.useCallback((error: Error | null): boolean => {
    const message = error?.message.toLowerCase() ?? '';
    return (
      message.includes('uncommitted changes') ||
      message.includes('local changes') ||
      message.includes('your local changes would be overwritten') ||
      message.includes('please commit your changes or stash them') ||
      message.includes('cannot rebase: you have unstaged changes') ||
      message.includes('error: cannot pull with rebase')
    );
  }, []);

  const addOperationLog = React.useCallback((message: string, status: OperationLogEntry['status']) => {
    setOperationLogs(prev => [...prev, { message, status, timestamp: Date.now() }]);
  }, []);

  const updateLastLog = React.useCallback((status: OperationLogEntry['status'], message?: string) => {
    setOperationLogs(prev => {
      if (prev.length === 0) return prev;
      const updated = [...prev];
      const last = updated[updated.length - 1];
      updated[updated.length - 1] = { ...last, status, message: message || last.message };
      return updated;
    });
  }, []);

  const resetOperationLogs = React.useCallback(() => {
    setOperationLogs([]);
  }, []);

  const handleOperationComplete = React.useCallback(() => {
    setOperationLogs([]);
    setBranchOperation(null);
  }, []);

  const handleBranchIntegration = React.useCallback(
    async (operation: Exclude<BranchOperation, null>, target: BranchIntegrationTarget) => {
      if (!gitDirectory) return;
      const recovery = target.kind === 'remote' ? operationRecovery.start() : null;
      if (target.kind === 'remote' && !recovery) return;
      setBranchOperation(operation);
      resetOperationLogs();

      const currentBranch = status?.current;
      let integrationRef = target.branch;

      try {
        integrationRef = await resolveBranchIntegrationRef({
          directory: gitDirectory,
          git,
          target,
          runPlannedFetch: async (remoteTarget) => {
            addOperationLog(`Fetching ${remoteTarget.label}...`, 'running');
            if (!status || !recovery) throw new BoundGitNetworkOperationError('branch-required');
            await runBoundGitNetworkOperation({
              action: 'fetch',
              directory: gitDirectory,
              fetchTarget: {
                remoteName: remoteTarget.remote,
                sourceRef: remoteTarget.sourceRef,
                destinationRef: remoteTarget.destinationRef,
              },
              remoteName: remoteTarget.remote,
              status,
              sourceControl,
              git,
              onOperation: recovery.onOperation,
            });
            if (!recovery.isCurrent()) throw new BoundGitNetworkOperationError('stale-runtime');
            updateLastLog('done', `Fetched ${remoteTarget.label}`);
          },
        });
        if (recovery && !recovery.isCurrent()) throw new BoundGitNetworkOperationError('stale-runtime');

        if (operation === 'merge') {
          addOperationLog(`Merging ${target.label} into ${currentBranch}...`, 'running');
          if (!git.merge) throw new Error('Git merge is unavailable on this runtime');
          const result = await git.merge(gitDirectory, { branch: integrationRef });

          if (result.conflict) {
            updateLastLog('error', 'Merge conflicts detected');
            openConflictDialog(result.conflictFiles ?? [], 'merge');
          } else {
            updateLastLog('done', `Merged ${target.label} into ${currentBranch}`);
            clearConflictState();
            addOperationLog('Refreshing repository status...', 'running');
            await refreshStatusAndBranches();
            await refreshLog();
            updateLastLog('done', 'Repository status updated');
          }
        } else {
          addOperationLog(`Rebasing ${currentBranch} onto ${target.label}...`, 'running');
          if (!git.rebase) throw new Error('Git rebase is unavailable on this runtime');
          const result = await git.rebase(gitDirectory, { onto: integrationRef });

          if (result.conflict) {
            updateLastLog('error', 'Rebase conflicts detected');
            openConflictDialog(result.conflictFiles ?? [], 'rebase');
          } else {
            updateLastLog('done', `Rebased ${currentBranch} onto ${target.label}`);
            clearConflictState();
            addOperationLog('Refreshing repository status...', 'running');
            await refreshStatusAndBranches();
            await refreshLog();
            updateLastLog('done', 'Repository status updated');
          }
        }
      } catch (err) {
        if (isUncommittedChangesError(err instanceof Error ? err : null)) {
          updateLastLog('error', 'Uncommitted changes detected');
          setStashRetry({ directory: gitDirectory, operation, branch: integrationRef, label: target.label });
          setStashDialogOpen(true);
        } else {
          const message = err instanceof BoundGitNetworkOperationError
            ? t('gitView.toast.syncActionFailed', { action: t('gitView.sync.fetch') })
            : err instanceof Error
              ? err.message
              : operation === 'merge'
                ? `Failed to merge ${target.label}`
                : `Failed to rebase onto ${target.label}`;
          updateLastLog('error', message);
        }
      } finally {
        recovery?.finish();
      }
    },
    [gitDirectory, git, sourceControl, status, operationRecovery, refreshStatusAndBranches, refreshLog, isUncommittedChangesError, openConflictDialog, clearConflictState, addOperationLog, updateLastLog, resetOperationLogs, t]
  );

  const handleMerge = React.useCallback(
    (target: BranchIntegrationTarget) => {
      void handleBranchIntegration('merge', target);
    },
    [handleBranchIntegration]
  );

  const handleRebase = React.useCallback(
    (target: BranchIntegrationTarget) => {
      void handleBranchIntegration('rebase', target);
    },
    [handleBranchIntegration]
  );

  const handleAbortConflict = React.useCallback(async () => {
    const { directory, operation } = conflict;
    if (!directory) return;
    try {
      if (operation === 'merge') {
        if (!git.abortMerge) throw new Error('Git abort merge is unavailable on this runtime');
        await git.abortMerge(directory);
        toast.success(t('gitView.toast.mergeAborted'));
      } else {
        if (!git.abortRebase) throw new Error('Git abort rebase is unavailable on this runtime');
        await git.abortRebase(directory);
        toast.success(t('gitView.toast.rebaseAborted'));
      }
      clearConflictState();
      await Promise.all([fetchStatus(directory, git), fetchBranches(directory, git)]);
      await fetchLog(directory, git, logMaxCountLocal);
    } catch (err) {
      const message = err instanceof Error ? err.message : `Failed to abort ${operation}`;
      toast.error(message);
    }
  }, [conflict, git, fetchStatus, fetchBranches, fetchLog, logMaxCountLocal, clearConflictState, t]);

  const conflictCount = React.useMemo(
    () => (status?.files ?? []).filter(isConflictedStatusFile).length,
    [status?.files]
  );

  const handleContinueOperation = React.useCallback(async () => {
    if (!gitDirectory) return;

    try {
      const isMerge = !!status?.mergeInProgress?.head;
      const isRebase = !!(status?.rebaseInProgress?.headName || status?.rebaseInProgress?.onto);

      if (isMerge) {
        const result = git.continueMerge
          ? await git.continueMerge(gitDirectory)
          : null;
        if (result?.conflict) {
          openConflictDialog(result.conflictFiles ?? [], 'merge');
          toast.error(t('gitView.toast.mergeConflictsDetected'));
        } else if (result) {
          clearConflictState();
          toast.success(t('gitView.toast.mergeCompleted'));
          await refreshStatusAndBranches();
          await refreshLog();
        }
      } else if (isRebase) {
        const result = git.continueRebase
          ? await git.continueRebase(gitDirectory)
          : null;
        if (result?.conflict) {
          openConflictDialog(result.conflictFiles ?? [], 'rebase');
          toast.error(t('gitView.toast.rebaseConflictsDetected'));
        } else if (result) {
          clearConflictState();
          toast.success(t('gitView.toast.rebaseStepCompleted'));
          await refreshStatusAndBranches();
          await refreshLog();
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t('gitView.toast.continueOperationFailed');
      toast.error(message);
    }
  }, [gitDirectory, git, status, refreshStatusAndBranches, refreshLog, openConflictDialog, clearConflictState, t]);

  const handleAbortOperation = React.useCallback(async () => {
    if (!gitDirectory) return;

    try {
      const isMerge = !!status?.mergeInProgress?.head;
      if (isMerge) {
        if (!git.abortMerge) throw new Error('Git abort merge is unavailable on this runtime');
        await git.abortMerge(gitDirectory);
        toast.success(t('gitView.toast.mergeAborted'));
      } else {
        if (!git.abortRebase) throw new Error('Git abort rebase is unavailable on this runtime');
        await git.abortRebase(gitDirectory);
        toast.success(t('gitView.toast.rebaseAborted'));
      }
      clearConflictState();
      await refreshStatusAndBranches();
      await refreshLog();
    } catch (err) {
      const message = err instanceof Error ? err.message : t('gitView.toast.abortOperationFailed');
      toast.error(message);
    }
  }, [gitDirectory, git, status, refreshStatusAndBranches, refreshLog, clearConflictState, t]);

  const handleResolveWithAIFromBanner = React.useCallback(() => {
    if (!gitDirectory) return;

    const isMerge = !!status?.mergeInProgress?.head;
    const operation = isMerge ? 'merge' : 'rebase';

    const filesWithConflicts = (status?.files ?? []).filter(isConflictedStatusFile).map((f) => f.path);

    setConflict((held) => ({ directory: gitDirectory, files: filesWithConflicts.length > 0 || held.directory !== gitDirectory ? filesWithConflicts : held.files, operation }));
    setConflictDialogOpen(true);
  }, [gitDirectory, status]);

  const handleStashAndRetry = React.useCallback(
    async (restoreAfter: boolean) => {
      const { directory, operation, branch } = stashRetry;
      if (!directory) return;
      const held = useGitStore.getState().directories.get(directory)?.status;
      const currentBranch = held?.current;
      const branchLabel = stashRetry.label || branch;
      const hadStagedChanges = (held?.files ?? []).some(isStagedStatusFile);
      const retry = createRetryStash(git, directory, operation, branchLabel);
      let stash: RetryStash;
      try {
        stash = await retry.push(restoreAfter);
        if (hadStagedChanges) bumpIndexRevision(directory);
      } catch (stashErr) {
        toast.error(stashErr instanceof Error ? stashErr.message : 'Failed to stash changes');
        if (await retry.mayHaveStashed()) toast.info(t('gitView.toast.restoreStashManually'));
        return;
      }

      let operationSucceeded = false;

      try {
        if (operation === 'merge') {
          if (!git.merge) throw new Error('Git merge is unavailable on this runtime');
          const result = await git.merge(directory, { branch });
          if (result.conflict) {
            setConflict({ directory, files: result.conflictFiles ?? [], operation: 'merge' });
            setConflictDialogOpen(true);
          } else {
            operationSucceeded = true;
            toast.success(t('gitView.toast.mergedIntoBranch', { branch: branchLabel, currentBranch: currentBranch || '' }));
          }
        } else {
          if (!git.rebase) throw new Error('Git rebase is unavailable on this runtime');
          const result = await git.rebase(directory, { onto: branch });
          if (result.conflict) {
            setConflict({ directory, files: result.conflictFiles ?? [], operation: 'rebase' });
            setConflictDialogOpen(true);
          } else {
            operationSucceeded = true;
            toast.success(t('gitView.toast.rebasedOntoBranch', { currentBranch: currentBranch || '', branch: branchLabel }));
          }
        }

        if (restoreAfter && operationSucceeded && stash.pending && stash.hash) {
          try {
            await git.popGitStash(directory, { ref: stash.hash });
            bumpIndexRevision(directory);
            stash.pending = false;
            toast.success(t('gitView.toast.stashedRestored'));
          } catch (popErr) {
            const popMessage = popErr instanceof Error ? popErr.message : t('gitView.toast.restoreStashFailed');
            toast.error(popMessage);
          }
        }

        await Promise.all([fetchStatus(directory, git), fetchBranches(directory, git)]);
        await fetchLog(directory, git, logMaxCountLocal);
      } catch (err) {
        if (restoreAfter && stash.pending && stash.hash) {
          try {
            await git.popGitStash(directory, { ref: stash.hash });
            bumpIndexRevision(directory);
            stash.pending = false;
          } catch {
            stash.pending = true;
          }
        }
        throw err;
      } finally {
        if (restoreAfter && stash.pending) toast.info(t('gitView.toast.restoreStashManually'));
      }
    },
    [bumpIndexRevision, git, stashRetry, fetchStatus, fetchBranches, fetchLog, logMaxCountLocal, t]
  );

  const handleCommitActionSuccess = React.useCallback(() => {
    if (gitDirectory) {
      fetchStatus(gitDirectory, git);
      fetchBranches(gitDirectory, git);
      fetchLog(gitDirectory, git, logMaxCountLocal);
    }
  }, [gitDirectory, fetchStatus, fetchBranches, fetchLog, logMaxCountLocal, git]);

  const handleCommitConflict = React.useCallback((result: CommitConflictResult) => {
    if (!result.conflict) return;

    if (result.operation === 'cherry-pick' || result.operation === 'revert') {
      toast.error(t('gitView.history.actions.conflictToastTitle'), {
        description: t('gitView.history.actions.conflictToastDescription', {
          files: result.conflictFiles?.join(', ') ?? 'unknown files',
        }),
      });
      if (gitDirectory) {
        fetchStatus(gitDirectory, git);
        fetchBranches(gitDirectory, git);
        fetchLog(gitDirectory, git, logMaxCountLocal);
      }
      return;
    }

    openConflictDialog(result.conflictFiles ?? [], result.operation);
  }, [t, openConflictDialog, gitDirectory, fetchStatus, fetchBranches, fetchLog, logMaxCountLocal, git]);

  const handleToggleExpandAllWorking = React.useCallback(() => {
    if (expandedWorkingKeys.size > 0) {
      setExpandedWorkingKeys(new Set());
      return;
    }
    setExpandedWorkingKeys(new Set(changeGroups.flatMap((group) => group.entries.map((file) => workingEntryKey(entryOf(group, file.path))))));
  }, [changeGroups, expandedWorkingKeys.size, setExpandedWorkingKeys]);

  const openWorkingWalkthrough = React.useCallback(() => {
    const directory = gitDirectory ?? currentDirectory ?? '';
    if (!directory) return;
    const target: WalkthroughTarget = {
      source: { kind: 'working-tree', scope: 'all' },
    };
    requestWalkthroughTarget(directory, target);
    openContextPanelTab(panelDirectory ?? directory, { mode: 'walkthrough', targetDirectory: null });
  }, [currentDirectory, gitDirectory, openContextPanelTab, panelDirectory, requestWalkthroughTarget]);

  const activateRepository = repositoriesOwner.activate;
  const handleOpenWorkingFileInEditor = React.useCallback((repository: string, filePath: string, diffData: DiffData | null, staged: boolean) => {
    activateRepository(repository);
    void openEditorAtWorking(filePath, diffData, staged, repository);
  }, [activateRepository, openEditorAtWorking]);

  const effectiveDiffLayout: 'inline' | 'side-by-side' = diffLayoutPreference === 'side-by-side' ? 'side-by-side' : 'inline';
  const totalWorkingFileCount = changeEntries.length;
  const hasWorkingChanges = totalWorkingFileCount > 0;
  const showWorkingReviewAction = hasWorkingChanges && Boolean(currentSessionId) && !isMobile && !isVSCodeRuntime();
  const showWorkingWalkthroughAction = hasWorkingChanges && !isMobile && !isVSCodeRuntime();

  const headerRemotes = React.useMemo(
    () => withRepositorySshHostNames(remotes, binding.read?.repository),
    [binding.read?.repository, remotes],
  );
  const headerActions = useGitHeaderActions({
    runSyncAction: handleSyncAction, removeRemote: handleRemoveRemote, checkoutBranch: handleCheckoutBranch,
    createBranch: handleCreateBranch, renameBranch: handleRenameBranch, applyIdentity: handleApplyIdentity,
    configureRepository: () => setRepositoryConfigurationOpen(true),
    openIdentityMenu: () => void refreshIdentityAccounts(sourceControl, profiles.map((profile) => profile.account)),
    openUpdateBranch: () => setIsUpdateBranchDialogOpen(true), openReintegrateCommits: () => setIsIntegrateCommitsDialogOpen(true),
    startReview: () => setReviewDialogOpen(true), openWalkthrough: openWorkingWalkthrough,
    openPullRequest: () => { if (gitDirectory) openContextPanelTab(panelDirectory ?? gitDirectory, { mode: 'pr' }); },
    selectRepository: selectHeaderRepository,
  });
  const dirtySwitch = {
    onCommitAndSwitch: async (message: string, pushAfter: boolean) => {
      const branch = pendingDirtySwitchBranch;
      if (!branch || !gitDirectory) return;
      const sourceBranch = status?.current ?? null;
      if (!git.createGitCommit) throw new Error('Git commit is unavailable on this runtime');
      await git.createGitCommit(gitDirectory, message, { addAll: true });
      bumpIndexRevision(gitDirectory);
      let pushedRemoteName: string | null = null;
      if (pushAfter) {
        const knownRemoteNames = binding.read?.repository.remotes.map((entry) => entry.name)
          ?? remotes.map((entry) => entry.name);
        const target = sourceBranch
          ? dirtySwitchPushTarget(sourceBranch, status?.tracking, knownRemoteNames, binding.contexts[0]?.primaryRemote ?? knownRemoteNames[0] ?? null)
          : null;
        try {
          if (!target || !sourceBranch) throw new Error(t('mobile.changes.noRemote'));
          await runContributorAwarePush({
            directory: gitDirectory,
            branch: sourceBranch,
            remoteName: target.remoteName,
            sourceControl,
            git,
            choose: contributorDestination.choose,
            destinationRef: target.destinationRef,
          });
          pushedRemoteName = target.remoteName;
        } catch (error) {
          console.error('Push after commit failed:', error);
          toast.error(t('gitView.dirtySwitch.pushFailed'));
          await refreshStatusAndBranches();
          await refreshLog();
          setPendingDirtySwitchBranch(null);
          return;
        }
      }
      toast.success(pushedRemoteName
        ? t('gitView.toast.pushedToUpstream', { name: pushedRemoteName })
        : sourceBranch
          ? t('gitView.dirtySwitch.committedNotPushed', { branch: sourceBranch })
          : t('gitView.toast.commitCreated'));
      await refreshStatusAndBranches();
      await refreshLog();
      setPendingDirtySwitchBranch(null);
      await performCheckout(branch);
    },
    onGenerateMessage: async () => {
      if (!gitDirectory) return '';
      const paths = (status?.files ?? []).map((file) => file.path).sort();
      const { message } = await generateSessionCommitMessage(gitDirectory, paths);
      return subjectWithGitmoji(message.subject?.trim() ?? '');
    },
    onRevertAndSwitch: async () => {
      const branch = pendingDirtySwitchBranch;
      if (!branch || !gitDirectory) return;
      const paths = (status?.files ?? []).map((file) => file.path);
      await revertPaths(gitDirectory, paths, { everything: true, scope: 'all' });
      const fresh = await git.getGitStatus(gitDirectory);
      if (!fresh.isClean && (fresh.files?.length ?? 0) > 0) {
        toast.error(t('gitView.dirtySwitch.revertIncomplete'));
        return;
      }
      setPendingDirtySwitchBranch(null);
      await performCheckout(branch);
    },
  };

  const onStashesChanged = async (change?: { affectsIndex?: boolean }) => {
    if (gitDirectory && change?.affectsIndex) {
      bumpIndexRevision(gitDirectory);
    }
    await refreshStatusAndBranches(false);
    await refreshLog();
  };

  const refreshIntegrateCommits = () => {
    if (!gitDirectory) return;
    fetchStatus(gitDirectory, git);
    fetchBranches(gitDirectory, git);
    fetchLog(gitDirectory, git, logMaxCountLocal);
  };

  const retryPostBootstrap = () => {
    if (!normalizedCurrentBootstrapDirectory) return;
    setPostBootstrapRefresh({ directory: normalizedCurrentBootstrapDirectory, status: 'refreshing' });
  };

  return {
    t, git, sourceControl, runtime, isMobile, onLayout, setRootRef, opening,
    draftSpace, currentDirectory, panelDirectory, gitDirectory, shouldHideGitState, postBootstrapRefreshFailed, retryPostBootstrap,
    unreadable, isGitRepo, status, picksByHand, repositoryListing, rootIsGitRepo, nestedRepos, ensureNestedRepos, repairActions,
    activeScope, handleScopeChange, isWide, focusRequest, dropFocusRequest,
    stagedCount, commitMessage, setCommitMessage, generatedHighlights, handleInsertHighlights, handleGenerateCommitMessage,
    isGeneratingMessage, handleCommit, commitAction, operationRecovery, hasPendingIndexMutation, settingsGitmojiEnabled,
    activeRepositoryName, headerRepositoryName, pickerRepositories, repositoryOptions, allRepositoryDirectories,
    localBranches, remoteBranches, branches, syncAction, headerRemotes, headerActions, removingRemoteName,
    sourceControlIdentities, sourceControlProviders,
    activeIdentityProfile, availableIdentities, isSettingIdentity, identityAttention, identityApplicabilityOf, worktreeMetadata,
    openStashes, canShowBranchWorkflows, integrateCommitsProps, integrateConflicts,
    showWorkingReviewAction, showWorkingWalkthroughAction, reviewFlowSubmitting, prChipStatus, refreshAfterGitAction,
    handleContinueOperation, handleAbortOperation, handleResolveWithAIFromBanner, conflictCount, isLoading,
    hasWorkingChanges, totalWorkingFileCount, unreviewedOnly, setUnreviewedOnly, changeGroups, workingDiffStatsOf,
    handleRevertAll, handleRevertDirectory, getWorkingLayoutForFile, diffWrapLines, setDiffWrapLines, diffHideWhitespace, setDiffHideWhitespace,
    effectiveDiffLayout, handleHeaderLayoutChange, handleToggleExpandAllWorking, contentRevisionOf, activateRepository,
    expandedWorkingKeys, handleToggleWorkingEntryExpanded, selectedWorkingEntry, selectWorkingEntry, revealWorkingEntry,
    openingEditor, handleOpenWorkingFileInEditor, lastTurnCount, prChangeRequestTerm, showAllRepositories, setShowAllRepositories,
    selectHeaderRepository, currentSessionId, handleCopyCommitHash, handleCommitConflict, handleCommitActionSuccess, historyBranchDivider,
    isRepositoryConfigurationOpen, setRepositoryConfigurationOpen, reviewDialogOpen, setReviewDialogOpen, handleStartReviewFlow,
    isUpdateBranchDialogOpen, setIsUpdateBranchDialogOpen, branchOperation, branchIntegrationRemoteBranches, updateTargetBranch,
    handleMerge, handleRebase, isBusy, operationLogs, handleOperationComplete,
    isIntegrateCommitsDialogOpen, setIsIntegrateCommitsDialogOpen, defaultTargetBranch, integrateRefreshKey, refreshIntegrateCommits,
    isStashesDialogOpen, setIsStashesDialogOpen, stagedChangeEntries, onStashesChanged,
    isGitmojiPickerOpen, setIsGitmojiPickerOpen, gitmojiSearch, setGitmojiSearch, gitmojiEmojis, handleSelectGitmoji,
    publishChooser, contributorDestination,
    conflictDialogOpen, setConflictDialogOpen, conflict, handleAbortConflict, clearConflictState,
    pendingDirtySwitchBranch, setPendingDirtySwitchBranch, dirtySwitch,
    stashDialogOpen, setStashDialogOpen, stashRetry, handleStashAndRetry,
  };
}

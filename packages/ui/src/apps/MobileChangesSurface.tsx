import { isCompleteIdentity } from '@/lib/api/git-identity';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useIsContributorWorktree } from '@/hooks/useIsContributorWorktree';

import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { ChangesPanel } from '@/components/views/git/ChangesPanel';
import { isStagedStatusFile, isWorkingStatusFile as isUnstagedStatusFile } from '@/components/views/diffView/diffData';
import { useMobileChangesReview, useMobileTurnFiles } from './useMobileChangesReview';
import { UnreviewedFilesToggle } from '@/components/views/UnreviewedFilesToggle';
import type { WorkingEntry } from '@/components/views/git/workingEntry';
import type { GitStatus } from '@/lib/api/types';
import { BranchSelector } from '@/components/views/git/BranchSelector';
import type { WalkthroughTarget } from '@/lib/walkthrough/types';
import { MobileWalkthroughScreen } from './MobileWalkthroughScreen';
import { MobileComparisonFileList } from './MobileComparisonFileList';
import { BranchComparisonSelector } from '@/components/views/git/BranchComparisonSelector';
import { CommitComparisonSelector } from '@/components/views/git/CommitComparisonSelector';
import { branchRefLabel } from '@/components/views/git/baseBranch';
import { branchPathRevisions, canChooseBranchBase, isBranchScopeDefinitelyUnavailable, isBranchScopeOffered, useRangeKeyedCache } from '@/components/views/branchDiffScope';
import { CommitSection } from '@/components/views/git/CommitSection';
import { ConflictDialog } from '@/components/views/git/ConflictDialog';
import { DirtyBranchSwitchDialog } from '@/components/views/git/DirtyBranchSwitchDialog';
import { checkoutAndReport, commitAndSwitchBranch, revertAndSwitchBranch } from '@/components/views/git/switchBranch';
import { captureGitActionRuntime } from '@/components/views/git/gitActionRuntime';
import { GitPanelSyncActions } from '@/components/views/git/GitPanelSyncActions';
import { gitRequestErrorMessage } from '@/components/views/git/gitRequestErrorMessage';
import { ContributorDestinationDialog } from '@/components/views/git/ContributorDestinationDialog';
import { useContributorDestinationChooser } from '@/components/views/git/contributorDestination';
import { RepositoryConfigurationDialog } from '@/components/sections/openchamber/SourceControlBindingSettings';
import { IdentityDropdown } from '@/components/views/git/GitHeader';
import { useGitIdentitiesStore } from '@/stores/useGitIdentitiesStore';
import { applyIdentityToRepository, identityApplicability } from '@/lib/source-control/applyIdentity';
import { instanceSshHostsFrom, repositoryRemoteTraits,
  selectableIdentities,
  identityDisplayName,
  identityAccountConnected,
  activeIdentityFor,
} from '@/lib/source-control/identity';
import { useConnectedAccountIds, useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import type { GitIdentityProfile } from '@/lib/api/types';
import { InProgressOperationBanner } from '@/components/views/git/InProgressOperationBanner';
import { hasUncommittedTrackedChanges, isConflictedStatusFile } from '@/components/views/git/changeStatus';
import { type ContextExpansionRequest } from '@/components/views/PierreDiffViewer';
import { ReviewSubmitButton } from '@/components/review/ReviewSubmitButton';
import { ChangeRequestReviewContext, useComparisonReview } from '@/components/review/useChangeRequestReview';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { readDirectoryStatus, useMobileChangedFileOpen } from '@/hooks/useMobileChangedFileOpen';
import { useRepositoryBinding } from '@/lib/source-control/repository-binding';
import { hasConfigChangedGrant } from '@/lib/source-control/types';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';
import { panelContentDirectory } from '@/lib/spaces/space-creation-requests';
import { SpacePreparing } from '@/components/session/spaces/SpacePreparing';
import { useProjectRepositories } from '@/hooks/useProjectRepositories';
import { useBranchComparisonBase } from '@/hooks/useBranchComparisonBase';
import { useBranchPullRequestRequest } from '@/hooks/useBranchPullRequestRequest';
import { useMobileChangesCommentNavigation } from '@/hooks/useMobileChangesCommentNavigation';
import { useCommentJumpComparison } from '@/hooks/useReviewScopeCommentJump';
import { useRequestedCommitComparison } from '@/hooks/useRequestedCommitComparison';
import { usePullRequestComparison } from '@/hooks/usePullRequestComparison';
import { PullRequestComparisonSelector } from '@/components/views/git/PullRequestComparisonSelector';
import { ChangeRequestDiffUnavailable } from '@/components/views/git/ChangeRequestDiffUnavailable';
import { useGitComparison, type GitComparisonSource } from '@/hooks/useGitComparison';
import { useGitBaseBranchStore } from '@/stores/useGitBaseBranchStore';
import { usePullRequestSelectionStore } from '@/stores/usePullRequestSelectionStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useLastTurnDiff } from '@/components/views/useLastTurnDiff';
import { ReviewFlowDialog } from '@/components/session/ReviewFlowDialog';
import { useReviewFlowStart } from '@/components/session/useReviewFlowStart';
import { cn } from '@/lib/utils';
import { fileDiffFromPatch } from '@/lib/diff/patchFileDiff';
import { parseDiffFromFile } from '@pierre/diffs';
import { GitPathUnavailableError } from '@/lib/api/git-path-diff';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { useChangeRequestTerm } from '@/lib/source-control/providers/registry';
import { useI18n } from '@/lib/i18n';
import { generateCommitMessage } from '@/lib/gitApi';
import type { GitRemote } from '@/lib/gitApi';
import { isOfficePreviewFile } from '@/lib/toolHelpers';
import { isDocumentVersions } from '@/components/views/files/documentVersions';
import { diffCommentOriginFromSource } from '@/lib/diffCommentOrigin';
import {
  useGitStore,
  useGitIdentity,
  useGitStatus,
  useGitBranches,
  useIsGitRepo,
  useGitLoadingStatus,
} from '@/stores/useGitStore';
import { NestedRepoResolutionStates } from '@/components/views/git/NestedRepoResolutionStates';
import { GitRepositoryUnreadableState } from '@/components/views/git/GitRepositoryUnreadableState';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { BoundGitNetworkOperationError, GitOperationResultError, runBoundGitNetworkOperation, describeGitSyncOutcome, type GitSyncOutcome } from '@/lib/boundGitNetworkOperation';
import { useGitOperationRecovery } from '@/components/views/git/useGitOperationRecovery';
import { GitOperationStatus } from '@/components/views/git/GitOperationStatus';
import { PendingGitOperationError } from '@/lib/source-control/git-operation-recovery';
import { useGitPublishChooser } from '@/components/views/git/useGitPublishChooser';
import { PublishDialog } from '@/components/views/git/PublishDialog';
import { useCommitBox, usePerRepository } from '@/components/views/git/useCommitBox';
import { useMobileWorkingChanges, type MobileChangesRepository } from './useMobileWorkingChanges';
import { useCommitCelebration } from '@/components/views/git/useCommitCelebration';
import { LIST_ROUTE, useMobileChangesNavigation, type MobileChangesInitialDiff } from '@/hooks/useMobileChangesNavigation';
import { normalizePath } from '@/lib/pathNormalization';
import { commitRequestRepository, commitRequestShown, type MobileChangesCommitRequest } from './mobileChangesCommitRequest';
import { findFileRepository } from '@/lib/nestedRepositories';
import { isFilePathWithinDirectory, isSameRepoFile, toAbsoluteFilePath } from '@/lib/path-utils';
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS, MOBILE_HEADER_TWO_LINE_CLASS } from '@/components/ui/mobileHeader';
import { MobileChangesState, MobileCleanState, MobileDiffDetail, type ComparisonDiff, type MobileDiffData } from './MobileDiffDetail';
import { MOBILE_COMPARISON_ENTRY_RULES, mobileDiffFromPatch } from './mobileComparisonDiff';

type SyncAction = 'fetch' | 'pull' | 'sync' | 'publish' | null;

const LOADING_COMPARISON_DIFF: ComparisonDiff = { status: 'loading' };
const FULL_CONTEXT_DIFF_LINES = 1_000_000;

const NO_FILES: GitStatus['files'] = [];
const sameSubject = (subject: string): string => subject;
const COMMIT_LOG_COUNT = 25;
const NO_REMOTES: GitRemote[] = [];
const NO_REVERTING_PATHS: ReadonlySet<string> = new Set();

const diffCacheKey = (path: string, staged: boolean): string => staged ? `${path}\u0000staged` : path;

const switchedCommitRequests = new WeakSet<object>();
const takenCommitRequests = new WeakSet<object>();

const closestRepoFile = (file: string, directory: string, listed: readonly (string | undefined)[]): string | undefined => listed
  .filter((path): path is string => isSameRepoFile(file, directory, path))
  .sort((a, b) => a.length - b.length)[0];

type MobileChangesSurfaceProps = {
  onClose?: () => void;
  initialDiff?: MobileChangesInitialDiff | null;
  initialCommit?: MobileChangesCommitRequest | null;
  visible?: boolean;
  closing?: boolean;
  onNavigatedToChat?: () => void;
};

export const MobileChangesSurface: React.FC<MobileChangesSurfaceProps> = (props) => {
  const draftSpace = useDraftRemoteTarget();
  const rootDirectory = normalizePath(panelContentDirectory(draftSpace, useEffectiveDirectory())) ?? '';
  const discovered = useProjectRepositories(rootDirectory || null, { visible: props.visible ?? true });
  const requestedRepository = usePullRequestSelectionStore((state) => (rootDirectory ? state.changesRepositories.get(rootDirectory) : undefined));
  const repository = requestedRepository && discovered.repositoryOptions?.includes(requestedRepository)
    ? { ...discovered, gitDirectory: requestedRepository }
    : discovered;
  const commitRequest = props.initialCommit;
  React.useEffect(() => {
    if (!commitRequest || !rootDirectory || switchedCommitRequests.has(commitRequest)) return;
    switchedCommitRequests.add(commitRequest);
    const target = commitRequestRepository(rootDirectory, commitRequest);
    if (!target) return;
    usePullRequestSelectionStore.getState().clearChangesRepository(rootDirectory);
    useGitStore.getState().selectNestedRepo(rootDirectory, target);
  }, [commitRequest, rootDirectory]);
  if (draftSpace?.kind === 'preparing') return <SpacePreparing />;
  return <MobileChangesPane {...props} rootDirectory={rootDirectory} repository={repository} />;
};

interface MobileChangesPaneProps extends MobileChangesSurfaceProps {
  rootDirectory: string;
  repository: MobileChangesRepository;
}

export const MobileChangesPane: React.FC<MobileChangesPaneProps> = ({ rootDirectory, repository, onClose, initialDiff, initialCommit, visible = true, closing = false, onNavigatedToChat }) => {
  const { t } = useI18n();
  const { git, sourceControl } = useRuntimeAPIs();
  const { rootIsGitRepo, gitDirectory, nestedRepos, repositoryOptions } = repository;
  const currentDirectory = gitDirectory ?? rootDirectory;
  const status = useGitStatus(currentDirectory || null);
  const choosesPushDestination = useIsContributorWorktree(currentDirectory);
  const branches = useGitBranches(currentDirectory || null);
  const currentIdentity = useGitIdentity(currentDirectory || null);
  const [isRepositoryConfigurationOpen, setRepositoryConfigurationOpen] = React.useState(false);
  const [isApplyingIdentity, setIsApplyingIdentity] = React.useState(false);
  const gitIdentityProfiles = useGitIdentitiesStore((state) => state.profiles);
  const globalGitIdentity = useGitIdentitiesStore((state) => state.globalIdentity);
  const loadGitIdentityProfiles = useGitIdentitiesStore((state) => state.loadProfiles);
  const loadGlobalGitIdentity = useGitIdentitiesStore((state) => state.loadGlobalIdentity);
  React.useEffect(() => {
    void loadGitIdentityProfiles();
    void loadGlobalGitIdentity();
  }, [loadGitIdentityProfiles, loadGlobalGitIdentity]);
  const connectedAccountIds = useConnectedAccountIds();
  const sourceControlIdentities = useSourceControlAuthStore((state) => state.identities);
  const instanceSshHosts = React.useMemo(() => instanceSshHostsFrom(sourceControlIdentities), [sourceControlIdentities]);
  const refreshIdentityAccounts = useSourceControlAuthStore((state) => state.refreshIdentityAccounts);
  const availableIdentities = React.useMemo(
    () => selectableIdentities(gitIdentityProfiles, globalGitIdentity,
      (identity) => isCompleteIdentity(identity)
        && identityAccountConnected(identity, connectedAccountIds)),
    [gitIdentityProfiles, globalGitIdentity, connectedAccountIds],
  );

  const handleApplyIdentity = async (profile: GitIdentityProfile) => {
    if (!currentDirectory || isApplyingIdentity) return;
    setIsApplyingIdentity(true);
    try {
      const outcome = await applyIdentityToRepository(
        { directory: currentDirectory, identity: profile, remoteName: bindingRemoteName || null },
        { git, sourceControl },
      );
      if (outcome.status === 'failed') toast.error(t('gitView.toast.applyIdentityFailed'));
      else toast.success(t('gitView.toast.appliedIdentity', { name: identityDisplayName(profile, t) }));
    } finally {
      setIsApplyingIdentity(false);
    }
  };

  const isGitRepo = useIsGitRepo(currentDirectory || null);
  const isLoadingStatus = useGitLoadingStatus(currentDirectory || null);
  const setActiveDirectory = useGitStore((state) => state.setActiveDirectory);
  const ensureAll = useGitStore((state) => state.ensureAll);
  const ensureNestedRepos = useGitStore((state) => state.ensureNestedRepos);
  const selectNestedRepo = useGitStore((state) => state.selectNestedRepo);
  const fetchStatus = useGitStore((state) => state.fetchStatus);
  const fetchBranches = useGitStore((state) => state.fetchBranches);
  const prefetchDiffs = useGitStore((state) => state.prefetchDiffs);
  const beginDiffRead = useGitStore((state) => state.beginDiffRead);
  const setDiff = useGitStore((state) => state.setDiff);

  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const ownerKey = JSON.stringify([runtimeKey, rootDirectory]);
  const {
    navigation, setNavigation, turnFileRequest, setTurnFileRequest, showWorkingList, mode, route,
    modeMenuOpen, setModeMenuOpen, changeMode, setRoute, turnFileStatusReadRef,
  } = useMobileChangesNavigation({ ownerKey, initialDiff, visible: visible && !closing });
  useMobileChangedFileOpen({ request: turnFileRequest, rootDirectory, setRequest: setTurnFileRequest, showWorkingList });

  const currentBranch = status?.current ?? null;
  const commentJump = useCommentJumpComparison({ takeFrom: rootDirectory, visible, scope: mode, directory: currentDirectory, branch: currentBranch });
  const {
    commitComparison, selectedCommitHash, chooseCommit,
  } = useRequestedCommitComparison({
    directory: currentDirectory || null,
    branch: currentBranch,
    enabled: visible && mode === 'commit' && isGitRepo === true,
    requestedHash: commentJump.commitHash,
  });

  React.useEffect(() => {
    if (!initialCommit || takenCommitRequests.has(initialCommit) || !commitRequestShown(currentDirectory, initialCommit)) return;
    takenCommitRequests.add(initialCommit);
    setTurnFileRequest(null);
    setNavigation({ ownerKey, mode: 'commit', route: LIST_ROUTE });
  }, [currentDirectory, initialCommit]);
  const [syncActionIn, setSyncActionIn] = usePerRepository<Exclude<SyncAction, null>>();
  const syncAction = syncActionIn(currentDirectory);
  const commitCelebration = useCommitCelebration();
  const [visibleChangePaths, setVisibleChangePaths] = React.useState<string[]>([]);
  const [remotesIn, setRemotesIn] = usePerRepository<GitRemote[]>();
  const [diffLoadError, setDiffLoadError] = React.useState<string | null>(null);
  const [unavailablePath, setUnavailablePath] = React.useState<{ key: string; reason: 'nested_repository' | 'untracked_directory' } | null>(null);
  const repositoryDirectories = React.useMemo(
    () => [...(rootIsGitRepo && rootDirectory ? [rootDirectory] : []), ...(repositoryOptions ?? [])],
    [repositoryOptions, rootDirectory, rootIsGitRepo],
  );
  const detail = React.useMemo(() => {
    if (route.type !== 'diff') return null;
    if (route.repository) return { directory: route.repository, path: route.path };
    if (!repository.repositoriesKnown) return null;
    const file = toAbsoluteFilePath(rootDirectory, route.path);
    const holder = findFileRepository(file, repositoryDirectories) ?? currentDirectory;
    const inside = file.startsWith(`${holder}/`) ? file.slice(holder.length + 1) : route.path;
    return { directory: holder, path: route.path.endsWith('/') && !inside.endsWith('/') ? `${inside}/` : inside };
  }, [currentDirectory, repository.repositoriesKnown, repositoryDirectories, rootDirectory, route]);
  const detailDirectory = detail?.directory ?? currentDirectory;
  const detailPath = detail?.path ?? '';
  const detailFiles = useGitStore((state) => state.directories.get(detailDirectory)?.status?.files ?? NO_FILES);
  const activateOwned = repository.activate;
  const activateRepository = React.useCallback((directory: string) => {
    if (!rootDirectory) return;
    setTurnFileRequest(null);
    usePullRequestSelectionStore.getState().clearChangesRepository(rootDirectory);
    activateOwned?.(directory);
  }, [activateOwned, rootDirectory, setTurnFileRequest]);
  const openWorkingDiff = React.useCallback((directory: string, path: string, staged: boolean) => {
    setRoute({ type: 'diff', repository: directory, path, staged });
  }, [setRoute]);
  const working = useMobileWorkingChanges({
    repository, rootDirectory, activeDirectory: currentDirectory, activeStatus: status, onOpenDiff: openWorkingDiff, onActivate: activateRepository,
  });
  const [diffRetryNonce, setDiffRetryNonce] = React.useState(0);
  const contributorDestination = useContributorDestinationChooser();
  const publishChooser = useGitPublishChooser({ directory: currentDirectory, branch: status?.current, chooseContributor: contributorDestination.choose });
  const operationRecovery = useGitOperationRecovery(currentDirectory, git, sourceControl);
  const [pendingDirtySwitchBranch, setPendingDirtySwitchBranch] = React.useState<string | null>(null);
  const [conflictDialogOpen, setConflictDialogOpen] = React.useState(false);
  const [conflict, setConflict] = React.useState<{ directory: string; files: string[]; operation: 'merge' | 'rebase' }>({ directory: '', files: [], operation: 'rebase' });

  const openConflictDialog = React.useCallback((directory: string, files: string[], operation: 'merge' | 'rebase') => {
    setConflict({ directory, files, operation });
    setConflictDialogOpen(true);
  }, []);

  const setBaseOverride = useGitBaseBranchStore((state) => state.setOverride);
  const clearBaseOverride = useGitBaseBranchStore((state) => state.clearOverride);
  const binding = useRepositoryBinding(currentDirectory || null, sourceControl);
  const remoteNames = React.useMemo(
    () => new Set(binding.read?.repository.remotes.map((remote) => remote.name) ?? []),
    [binding.read],
  );
  const branchComparison = useBranchComparisonBase(currentDirectory || null, currentBranch, visible && isGitRepo === true, {
    branches, remoteNames, primaryRemote: binding.contexts[0]?.primaryRemote, readContext: binding.contexts[0] ?? null,
  }, commentJump.branchBase);
  const asksBranchPullRequest = visible && isGitRepo === true;
  useBranchPullRequestRequest(asksBranchPullRequest ? currentDirectory || null : null, asksBranchPullRequest ? currentBranch : null, binding);
  const showBranchOption = isBranchScopeOffered(currentBranch, branchComparison.base, branches?.all ?? [], binding.contexts[0]?.primaryRemote);
  const canChooseBase = branchComparison.base === null && canChooseBranchBase(currentBranch, branches?.all ?? [], binding.contexts[0]?.primaryRemote);
  const branchUnavailable = isGitRepo === false || isBranchScopeDefinitelyUnavailable(currentBranch, branchComparison.base, status !== null, branchComparison.resolved && !(mode === 'branch' && canChooseBase));
  const bindingRemoteName = binding.read?.binding?.remotes[0]?.name
    ?? binding.read?.repository.remotes.find((remote) => remote.name === 'origin')?.name
    ?? binding.read?.repository.remotes[0]?.name
    ?? '';
  const boundAccountId = binding.read
    ? binding.read.binding?.providers.find((provider) => provider.readiness === 'ready')?.accountId ?? null
    : undefined;
  const activeIdentityProfile = React.useMemo(
    () => activeIdentityFor(gitIdentityProfiles, globalGitIdentity, currentIdentity, (author) => ({
      id: 'local-config', name: author.userName, ...author, color: 'info', icon: 'user',
    }), boundAccountId),
    [boundAccountId, currentIdentity, gitIdentityProfiles, globalGitIdentity],
  );
  const identityAttention = React.useMemo(() => {
    const read = binding.read;
    if (!read?.binding || binding.status !== 'ready' || read.binding.state === 'bound') return null;
    return hasConfigChangedGrant(read.binding)
      ? t('gitView.identity.configChanged')
      : t('gitView.context.needsAttention');
  }, [binding.read, binding.status, t]);
  const requestedPr = usePullRequestSelectionStore((state) => (rootDirectory ? state.diffRequests.get(rootDirectory) : undefined));
  React.useEffect(() => {
    if (!requestedPr) return;
    setNavigation({ ownerKey, mode: 'pr', route: LIST_ROUTE });
  }, [ownerKey, requestedPr]);
  const prComparison = usePullRequestComparison(currentDirectory || null, currentBranch, binding.contexts[0] ?? null, visible && mode === 'pr' && isGitRepo === true, requestedPr);
  const prChangeRequestTerm = useChangeRequestTerm(prComparison.provider);
  const selectedPr = prComparison.selectedSource;
  React.useEffect(() => {
    if (!rootDirectory || !requestedPr || !status || selectedPr !== requestedPr) return;
    usePullRequestSelectionStore.getState().settleDiffRequest(rootDirectory, requestedPr);
  }, [requestedPr, rootDirectory, selectedPr, status]);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const selectedTurn = mode === 'turn' && navigation.ownerKey === ownerKey ? navigation : null;
  const turnSessionId = selectedTurn?.turnSessionId ?? currentSessionId;
  const turnDirectory = normalizePath(selectedTurn?.turnDirectory ?? null) ?? rootDirectory;
  const {
    diffs: lastTurnDiffs,
    loaded: hasTurnData,
    settled: turnDiffSettled,
    error: turnDiffError,
    retry: retryTurnDiff,
  } = useLastTurnDiff(turnSessionId, turnDirectory || undefined, { enabled: visible && mode === 'turn', live: true, from: selectedTurn?.turnId });
  const [reviewDialogOpen, setReviewDialogOpen] = React.useState(false);
  const closeReviewDialog = React.useCallback(() => {
    setReviewDialogOpen(false);
    onNavigatedToChat?.();
  }, [onNavigatedToChat]);
  const reviewFlow = useReviewFlowStart(currentSessionId, rootDirectory, closeReviewDialog);
  const comparisonSource = React.useMemo<GitComparisonSource | null>(() => {
    if (mode === 'pr') return prComparison.diffUnavailable ? null : selectedPr;
    if (mode === 'branch' && currentBranch && branchComparison.base) return { kind: 'branch', baseRef: branchComparison.base, headRef: currentBranch };
    if (mode === 'commit' && selectedCommitHash) return { kind: 'commit', hash: selectedCommitHash };
    return null;
  }, [branchComparison.base, currentBranch, mode, prComparison.diffUnavailable, selectedCommitHash, selectedPr]);
  const comparisonRevision = mode === 'branch' ? branchComparison.revision : '';
  const selectedPrHead = selectedPr ? prComparison.prs.find((pr) => pr.number === selectedPr.number)?.headSha : undefined;
  const commentOrigin = React.useMemo(
    () => diffCommentOriginFromSource(comparisonSource, { provider: prComparison.provider, revision: selectedPrHead }, currentDirectory),
    [comparisonSource, currentDirectory, prComparison.provider, selectedPrHead],
  );
  const { review: changeRequestReview, provider: reviewProvider } = useComparisonReview(prComparison, currentDirectory, visible && mode === 'pr');
  const comparison = useGitComparison(currentDirectory || null, comparisonSource, visible && isGitRepo === true, comparisonRevision, prComparison.readContext, prComparison.provider);
  const { fetchDiff: loadComparisonDiff, fetchFullFile: loadComparisonFullFile, fetchVersions: loadComparisonVersions } = comparison;
  const comparisonFiles = React.useMemo(() => comparison.files ? [...comparison.files].sort((a, b) => a.path.localeCompare(b.path)) : null, [comparison.files]);
  const openCommentFile = React.useCallback((path: string, sourceKey: string) => {
    setRoute({ type: 'comparison', path, sourceKey });
  }, [setRoute]);
  const {
    commentTarget, commentFullContextPath, unavailablePath: commentUnavailablePath, onTargetReached: onCommentTargetDone, clearCommentTargets,
  } = useMobileChangesCommentNavigation({
    jump: commentJump.jump, done: commentJump.done, leave: commentJump.leave, ownerKey, currentDirectory, mode, branch: currentBranch,
    branchBaseMissing: branchComparison.shownBaseMissing,
    comparisonKey: comparison.key, comparisonFiles: comparison.files, comparisonError: comparison.error,
    commentOrigin, openComparison: changeMode, openComparisonFile: openCommentFile,
  });
  const activeComparisonPath = route.type === 'comparison' && route.sourceKey === comparison.key ? route.path : null;
  const [comparisonRetry, setComparisonRetry] = React.useState(0);
  const fetchComparisonDiff = React.useCallback(async (path: string): Promise<ComparisonDiff> => {
    try {
      if (isOfficePreviewFile(path)) {
        const versions = await loadComparisonVersions(path);
        return { status: 'ready', diff: isDocumentVersions(versions.original, versions.modified) ? versions : { original: '', modified: '', isBinary: true } };
      }
      const { diff: patch } = await loadComparisonDiff(path);
      return { status: 'ready', diff: mobileDiffFromPatch(path, patch) };
    } catch (error) {
      return { status: 'error', message: error instanceof Error ? error.message : t('diffView.state.failedToLoadDiff') };
    }
  }, [loadComparisonDiff, loadComparisonVersions, t]);
  const branchDiffRevisions = React.useMemo(
    () => mode === 'branch' ? branchPathRevisions(comparison.files, comparisonRevision) : undefined,
    [comparison.files, comparisonRevision, mode],
  );
  const comparisonDiffs = useRangeKeyedCache<ComparisonDiff>(
    comparison.files ? comparison.key : null,
    visible && activeComparisonPath ? activeComparisonPath : '',
    visible ? fetchComparisonDiff : null,
    LOADING_COMPARISON_DIFF,
    JSON.stringify([mode === 'pr' ? comparison.revision : 0, comparisonRetry]),
    branchDiffRevisions,
    MOBILE_COMPARISON_ENTRY_RULES,
  );
  const activeComparisonDiff = activeComparisonPath ? comparisonDiffs.get(activeComparisonPath) ?? LOADING_COMPARISON_DIFF : null;
  const [contextExpansion, setContextExpansion] = React.useState<{ source: ComparisonDiff; request: ContextExpansionRequest } | null>(null);
  const [fullComparisonDiff, setFullComparisonDiff] = React.useState<{ source: ComparisonDiff; diff: MobileDiffData } | null>(null);
  const pendingContextExpansion = contextExpansion && contextExpansion.source === activeComparisonDiff ? contextExpansion.request : null;
  const activeFullComparisonDiff = fullComparisonDiff && fullComparisonDiff.source === activeComparisonDiff ? fullComparisonDiff.diff : null;
  React.useEffect(() => {
    const source = activeComparisonDiff;
    const needsFullContext = pendingContextExpansion !== null || commentFullContextPath === activeComparisonPath;
    if (!needsFullContext || !activeComparisonPath || source?.status !== 'ready' || activeFullComparisonDiff) return;
    let cancelled = false;
    const path = activeComparisonPath;
    const loadFullDiff = async (): Promise<MobileDiffData> => {
      if (mode === 'pr') {
        const { original, modified } = await loadComparisonFullFile(path);
        return { original, modified, fileDiff: parseDiffFromFile({ name: path, contents: original }, { name: path, contents: modified }) };
      }
      const { diff: patch } = await loadComparisonDiff(path, FULL_CONTEXT_DIFF_LINES);
      return { original: '', modified: '', fileDiff: fileDiffFromPatch(path, patch, { complete: true }) };
    };
    void (async () => {
      try {
        const diff = await loadFullDiff();
        if (!cancelled) setFullComparisonDiff({ source, diff });
      } catch (error) {
        if (cancelled) return;
        toast.error(error instanceof Error ? error.message : t('diffView.state.failedToLoadDiff'));
        setContextExpansion(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeComparisonDiff, activeComparisonPath, activeFullComparisonDiff, commentFullContextPath, loadComparisonDiff, loadComparisonFullFile, mode, pendingContextExpansion, t]);

  React.useEffect(() => {
    if (mode === 'branch' && branchUnavailable) changeMode('working');
  }, [branchUnavailable, changeMode, mode]);
  React.useEffect(() => {
    setNavigation((current) => current.ownerKey === ownerKey && current.route.type === 'comparison' && current.route.sourceKey !== comparison.key
      ? { ...current, route: LIST_ROUTE }
      : current);
  }, [comparison.key, ownerKey]);

  const { files: turnFiles, data: turnDiffData } = useMobileTurnFiles(lastTurnDiffs);

  const listKey = route.type !== 'list'
    ? null
    : mode === 'working'
      ? `${ownerKey}|working`
      : mode === 'turn'
        ? `${ownerKey}|turn|${currentSessionId ?? ''}`
        : comparison.key ? `${ownerKey}|${comparison.key}` : null;
  const listReady = route.type === 'list'
    && (mode === 'working' || (mode === 'turn' ? turnDiffSettled : comparisonFiles !== null));

  const changeEntries = React.useMemo(() => {
    const files = status?.files ?? [];
    const unique = new Map<string, (typeof files)[number]>();
    for (const file of files) {
      unique.set(file.path, file);
    }
    return Array.from(unique.values()).sort((a, b) => a.path.localeCompare(b.path));
  }, [status?.files]);

  React.useEffect(() => {
    if (!turnFileRequest || !visible || turnFileRequest.origin !== initialDiff) return;
    if (turnFileRequest.panelSessionId !== currentSessionId
      || (turnFileRequest.step === 'turn' && turnFileRequest.sessionId !== turnSessionId)
      || route.type !== 'list' || (mode !== 'turn' && (turnFileRequest.step === 'turn' || mode !== 'working'))) {
      setTurnFileRequest(null);
      return;
    }
    const sessionFolder = turnFileRequest.directory || rootDirectory;
    const file = toAbsoluteFilePath(sessionFolder, turnFileRequest.file);
    if (turnFileRequest.step === 'turn') {
      if (!turnDiffSettled) return;
      const inTurn = closestRepoFile(file, turnDirectory, lastTurnDiffs.map((diff) => diff.file));
      if (inTurn) {
        setTurnFileRequest(null);
        setNavigation({ ownerKey, mode: 'turn', route: { type: 'turn', path: inTurn },
          turnId: turnFileRequest.turnId, turnSessionId: turnFileRequest.sessionId, turnDirectory: turnFileRequest.directory });
        return;
      }
      return setTurnFileRequest({ ...turnFileRequest, step: 'changes' });
    }
    if (turnFileRequest.step === 'open' || !repository.repositoriesKnown || !currentDirectory) return;
    const holder = findFileRepository(file, repositoryDirectories);
    if (!holder && !isFilePathWithinDirectory(file, rootDirectory)) return setTurnFileRequest({ ...turnFileRequest, step: 'open' });
    if (!holder && rootIsGitRepo === false && nestedRepos === null) return showWorkingList();
    if (holder && holder !== currentDirectory) {
      if (turnFileRequest.picked) return showWorkingList();
      setTurnFileRequest({ ...turnFileRequest, picked: true });
      usePullRequestSelectionStore.getState().clearChangesRepository(rootDirectory);
      selectNestedRepo(rootDirectory, holder);
      return;
    }
    if (turnFileRequest.statusReadFor !== currentDirectory) {
      const { origin } = turnFileRequest;
      if (turnFileStatusReadRef.current?.origin === origin && turnFileStatusReadRef.current.directory === currentDirectory) return;
      turnFileStatusReadRef.current = { origin, directory: currentDirectory };
      void readDirectoryStatus(currentDirectory, git).then((read) => {
        setTurnFileRequest((current) => current?.origin === origin ? { ...current, statusReadFor: currentDirectory, statusReadFailed: !read } : current);
      });
      return;
    }
    const listed = turnFileRequest.statusReadFailed ? undefined : closestRepoFile(file, currentDirectory, changeEntries.map((candidate) => candidate.path));
    const entry = changeEntries.find((candidate) => candidate.path === listed);
    if (entry || turnFileRequest.statusReadFailed) {
      showWorkingList();
      if (entry) setNavigation({ ownerKey, mode: 'working', route: { type: 'diff', repository: currentDirectory, path: entry.path, staged: isStagedStatusFile(entry) && !isUnstagedStatusFile(entry) } });
    } else setTurnFileRequest({ ...turnFileRequest, step: 'open' });
  }, [changeEntries, currentDirectory, currentSessionId, turnDirectory, turnSessionId, git, initialDiff, lastTurnDiffs, mode, nestedRepos, ownerKey, repository.repositoriesKnown, repositoryOptions, rootDirectory, rootIsGitRepo, route.type, selectNestedRepo, showWorkingList, turnDiffSettled, turnFileRequest, visible]);

  const walkthroughTarget = React.useMemo<WalkthroughTarget | null>(() => {
    if (mode === 'working') return changeEntries.length > 0 ? { source: { kind: 'working-tree', scope: 'all' } } : null;
    if (!comparisonSource || !comparisonFiles?.length) return null;
    if (comparisonSource.kind === 'pr') return prComparison.readContext ? { source: comparisonSource, context: prComparison.readContext } : null;
    return { source: comparisonSource };
  }, [changeEntries.length, comparisonFiles, comparisonSource, mode, prComparison.readContext]);

  const stagedChangeEntries = React.useMemo(
    () => changeEntries.filter(isStagedStatusFile),
    [changeEntries],
  );

  const selectedDiff = useGitStore(React.useCallback((state) => {
    if (!detail || route.type !== 'diff') return null;
    return state.directories.get(detail.directory)?.diffCache.get(diffCacheKey(detail.path, route.staged)) ?? null;
  }, [detail, route]));

  const selectedFileEntry = React.useMemo(() => {
    if (route.type !== 'diff') return null;
    return detailFiles.find((entry) => entry.path === detailPath) ?? null;
  }, [detailFiles, detailPath, route]);

  const refreshStatusAndBranches = React.useCallback(async (showErrors = true, isCurrentVisit?: () => boolean) => {
    if (!currentDirectory) return;
    try {
      await Promise.all([
        fetchStatus(currentDirectory, git),
        fetchBranches(currentDirectory, git),
      ]);
    } catch (error) {
      if (showErrors && isCurrentVisit?.() !== false) {
        toast.error(error instanceof Error ? error.message : t('gitView.toast.refreshRepositoryFailed'));
      }
    }
  }, [currentDirectory, fetchBranches, fetchStatus, git, t]);

  const localBranches = React.useMemo(
    () => (branches?.all ?? []).filter((branch) => !branch.startsWith('remotes/')).sort(),
    [branches],
  );

  const remoteBranches = React.useMemo(
    () => (branches?.all ?? [])
      .filter((branch) => branch.startsWith('remotes/'))
      .map((branch) => branch.replace(/^remotes\//, ''))
      .sort(),
    [branches],
  );

  const performCheckout = React.useCallback(async (branch: string, isCurrentVisit = captureRuntimeInstance()) => {
    if (!currentDirectory) return;
    await checkoutAndReport(currentDirectory, branch.replace(/^remotes\//, ''), { git, toast, t, isCurrentVisit, refresh: () => refreshStatusAndBranches(true, isCurrentVisit) });
  }, [currentDirectory, git, refreshStatusAndBranches, t]);

  const handleCheckoutBranch = React.useCallback((branch: string) => {
    const normalized = branch.replace(/^remotes\//, '');
    if ((status?.files?.length ?? 0) > 0) {
      setPendingDirtySwitchBranch(normalized);
      return;
    }
    void performCheckout(normalized);
  }, [performCheckout, status?.files]);

  const handleCreateBranch = React.useCallback(async (branch: string) => {
    if (!currentDirectory) return;
    const { inVisit } = captureGitActionRuntime(currentDirectory, git);
    try {
      await inVisit(git.createBranch(currentDirectory, branch, currentBranch ?? 'HEAD'));
      if (!git.checkoutBranch) throw new Error('Branch checkout is unavailable on this runtime');
      await inVisit(git.checkoutBranch(currentDirectory, branch));
      await refreshStatusAndBranches();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('gitView.toast.createBranchFailed'));
      throw error;
    }
  }, [currentBranch, currentDirectory, git, refreshStatusAndBranches, t]);

  const refreshRemotes = React.useCallback(async () => {
    if (!currentDirectory) return;
    setRemotesIn(currentDirectory, await git.getRemotes(currentDirectory).catch(() => []));
  }, [currentDirectory, git, setRemotesIn]);

  const refreshAfterGitAction = React.useCallback(async (options?: { force?: boolean }) => {
    if (!currentDirectory) return;
    void Promise.allSettled([fetchBranches(currentDirectory, git), refreshRemotes()]);
    await fetchStatus(currentDirectory, git, options?.force ? { force: true } : undefined).catch(() => undefined);
  }, [currentDirectory, fetchBranches, fetchStatus, git, refreshRemotes]);

  React.useEffect(() => {
    if (!currentDirectory || !visible) return;
    setActiveDirectory(currentDirectory);
    void ensureAll(currentDirectory, git);
  }, [currentDirectory, ensureAll, git, setActiveDirectory, visible]);

  React.useEffect(() => {
    if (visible) void refreshRemotes();
  }, [refreshRemotes, visible]);

  React.useEffect(() => {
    if (!visible || mode !== 'working' || !currentDirectory || changeEntries.length === 0) return;
    const orderedPaths = Array.from(new Set([
      ...stagedChangeEntries.map((entry) => entry.path),
      ...visibleChangePaths,
      ...changeEntries.slice(0, 20).map((entry) => entry.path),
    ])).filter(Boolean);
    if (orderedPaths.length === 0) return;
    const timeoutId = window.setTimeout(() => {
      void prefetchDiffs(currentDirectory, git, orderedPaths, { maxFiles: 40 });
    }, 120);
    return () => window.clearTimeout(timeoutId);
  }, [changeEntries, currentDirectory, git, mode, prefetchDiffs, stagedChangeEntries, visibleChangePaths, visible]);

  const detailIsDiff = route.type === 'diff';
  const detailIsStaged = route.type === 'diff' && route.staged;
  const detailIsKnown = detail !== null;
  const detailIsCached = selectedDiff !== null;
  const detailPreviousPath = selectedFileEntry?.previousPath;
  const detailContentChange = useGitStore((state) => state.directories.get(detailDirectory)?.lastStatusChange ?? 0);
  React.useEffect(() => {
    if (!visible) return;
    if (!detailIsDiff) {
      setDiffLoadError(null);
      return;
    }
    if (!detailIsKnown) return;
    const cacheKey = diffCacheKey(detailPath, detailIsStaged);
    setUnavailablePath(null);
    if (!detailDirectory || detailIsCached) {
      setDiffLoadError(null);
      return;
    }

    let cancelled = false;
    const runtimeKey = getRuntimeKey();
    setDiffLoadError(null);
    if (!git.getGitFileDiff) {
      setDiffLoadError('Diff is unavailable on this runtime');
      return;
    }
    const endRead = beginDiffRead(detailDirectory, cacheKey);
    void git.getGitFileDiff(detailDirectory, { path: detailPath, staged: detailIsStaged || undefined, previousPath: detailPreviousPath })
      .then((response) => {
        if (cancelled) return;
        setDiff(detailDirectory, cacheKey, {
          original: response.original ?? '',
          modified: response.modified ?? '',
          isBinary: response.isBinary,
          submodule: response.submodule,
        }, runtimeKey);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof GitPathUnavailableError && error.reason !== 'path_not_found') {
          setUnavailablePath({ key: `${detailDirectory}\u0000${detailPath}`, reason: error.reason });
          return;
        }
        if (error instanceof GitPathUnavailableError) {
          void fetchStatus(detailDirectory, git, { force: true, silent: true });
        }
        setDiffLoadError(error instanceof Error ? error.message : String(error));
      })
      .finally(endRead);

    return () => {
      cancelled = true;
      endRead();
    };
  }, [beginDiffRead, detailContentChange, detailDirectory, detailIsCached, detailIsDiff, detailIsKnown, detailIsStaged, detailPath, detailPreviousPath, diffRetryNonce, fetchStatus, git, setDiff, visible]);

  const handleSyncAction = async (action: Exclude<SyncAction, null>, remote?: GitRemote, forceChoose = false) => {
    if (!currentDirectory) return;
    const recovery = operationRecovery.start();
    if (!recovery) return;
    const directory = currentDirectory;
    const named = (message: string) => working.describeResult(directory, message);
    setSyncActionIn(directory, action);
    const actionLabel = t(action === 'fetch' ? 'gitView.sync.fetch' : action === 'pull' ? 'gitView.sync.pull' : action === 'publish' ? 'gitView.publish.title' : 'gitView.sync.syncChanges');
    let syncOutcome: GitSyncOutcome | null = null;
    try {
      if (action === 'sync' || action === 'publish') {
        const execute = await publishChooser.prepare(action === 'publish' ? 'push' : 'sync', { forceChoose, onOperation: recovery.onOperation });
        syncOutcome = describeGitSyncOutcome(await execute());
      } else if (remote && status) {
        await runBoundGitNetworkOperation({
          action, directory, remoteName: remote.name, status, sourceControl, git, onOperation: recovery.onOperation,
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
    } catch (error) {
      if (error instanceof GitOperationResultError || error instanceof PendingGitOperationError) {
        if (recovery.sameRuntime()) await refreshAfterGitAction();
        if (recovery.isCurrent() && error instanceof GitOperationResultError && error.read.availability === 'available'
          && error.read.operation.state === 'conflicted' && error.read.operation.error.code === 'CONFLICT') {
          const afterConflict = await git.getGitStatus(directory).catch(() => null);
          const files = (afterConflict?.files ?? []).filter(isConflictedStatusFile).map((file) => file.path);
          if (files.length > 0) openConflictDialog(directory, files, 'merge');
        }
        return;
      }
      if (error instanceof BoundGitNetworkOperationError && error.code === 'stale-runtime') return;
      if (error instanceof BoundGitNetworkOperationError && publishChooser.errorMessage(error)) {
        toast.info(named(publishChooser.errorMessage(error) ?? ''));
        await refreshAfterGitAction();
        return;
      }
      await refreshAfterGitAction();
      toast.error(named(error instanceof BoundGitNetworkOperationError
        ? error.code === 'contributor-publish-cancelled-after-update'
          ? t('gitView.toast.contributorPublishCancelledAfterUpdate')
          : error.code === 'contributor-publish-cancelled'
            ? t('gitView.toast.contributorPublishCancelled')
            : t('gitView.toast.syncActionFailed', { action: actionLabel })
        : error instanceof Error ? gitRequestErrorMessage(error, t) : t('gitView.toast.syncActionFailed', { action: actionLabel })));
    } finally {
      recovery.finish();
      setSyncActionIn(directory, null);
    }
  };

  const stagedPaths = React.useMemo(() => stagedChangeEntries.map((file) => file.path), [stagedChangeEntries]);
  const commitBox = useCommitBox({
    directory: currentDirectory,
    stagedPaths,
    logMaxCount: COMMIT_LOG_COUNT,
    recovery: operationRecovery,
    publish: publishChooser,
    celebration: commitCelebration,
    subjectFor: sameSubject,
    describeResult: working.describeResult,
    setPublishing: (directory, publishing) => setSyncActionIn(directory, publishing ? 'publish' : null),
    onCommitted: () => void refreshRemotes(),
    onGenerated: () => {},
  });
  const { setCommitMessage, clearGeneratedHighlights, commitAction } = commitBox;
  const handleInsertHighlights = React.useCallback((highlights: string[]) => {
    const normalized = highlights.map((text) => text.trim()).filter(Boolean);
    if (normalized.length > 0) setCommitMessage((current) => `${current.trim()}${current.trim() ? '\n\n' : ''}${normalized.join('\n')}`.trim());
    clearGeneratedHighlights();
  }, [clearGeneratedHighlights, setCommitMessage]);

  const conflictCount = React.useMemo(
    () => (status?.files ?? []).filter(isConflictedStatusFile).length,
    [status?.files],
  );
  const mergeInProgress = Boolean(status?.mergeInProgress?.head);

  const handleContinueOperation = React.useCallback(async () => {
    if (!currentDirectory) return;
    const { inVisit } = captureGitActionRuntime(currentDirectory, git);
    try {
      if (mergeInProgress) {
        if (!git.continueMerge) throw new Error('Git continue merge is unavailable on this runtime');
        const result = await inVisit(git.continueMerge(currentDirectory));
        if (result.conflict) {
          openConflictDialog(currentDirectory, result.conflictFiles ?? [], 'merge');
          toast.error(t('gitView.toast.mergeConflictsDetected'));
        } else {
          toast.success(t('gitView.toast.mergeCompleted'));
        }
      } else {
        if (!git.continueRebase) throw new Error('Git continue rebase is unavailable on this runtime');
        const result = await inVisit(git.continueRebase(currentDirectory));
        if (result.conflict) {
          openConflictDialog(currentDirectory, result.conflictFiles ?? [], 'rebase');
          toast.error(t('gitView.toast.rebaseConflictsDetected'));
        } else {
          toast.success(t('gitView.toast.rebaseStepCompleted'));
        }
      }
      await refreshStatusAndBranches(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('gitView.toast.continueOperationFailed'));
    }
  }, [currentDirectory, git, mergeInProgress, openConflictDialog, refreshStatusAndBranches, t]);

  const abortOperation = React.useCallback(async (operation: 'merge' | 'rebase', directory = currentDirectory) => {
    if (!directory) return;
    const { inVisit } = captureGitActionRuntime(directory, git);
    try {
      const abort = operation === 'merge' ? git.abortMerge : git.abortRebase;
      if (!abort) throw new Error(`Git abort ${operation} is unavailable on this runtime`);
      await inVisit(abort(directory));
      toast.success(t(operation === 'merge' ? 'gitView.toast.mergeAborted' : 'gitView.toast.rebaseAborted'));
      await Promise.all([fetchStatus(directory, git), fetchBranches(directory, git)]).catch(() => undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('gitView.toast.abortOperationFailed'));
    }
  }, [currentDirectory, fetchBranches, fetchStatus, git, t]);

  const handleResolveWithAIFromBanner = React.useCallback(() => {
    const filesWithConflicts = (status?.files ?? []).filter(isConflictedStatusFile).map((file) => file.path);
    openConflictDialog(currentDirectory, filesWithConflicts, mergeInProgress ? 'merge' : 'rebase');
  }, [currentDirectory, mergeInProgress, openConflictDialog, status?.files]);

  const comparisonOrder = mode === 'turn' ? turnFiles : comparisonFiles;
  const { unreviewedOnly, setUnreviewedOnly, shownChangeGroups, isWorkingReviewed, comparisonReviewedPaths,
    toggleWorkingReview, toggleComparisonReview } = useMobileChangesReview({
    runtimeKey, mode, groups: working.groups, selectedDiff, setRoute, clearCommentTargets,
    openWorkingFile: (entry) => working.openDiff(entry.path, entry.section === 'staged', entry.repository),
    comparison: {
      files: comparisonOrder, key: comparison.key, activeDiffScope: mode,
      directory: mode === 'working' ? null : mode === 'turn' ? turnDirectory : currentDirectory,
      filesReady: mode === 'turn' ? hasTurnData : comparisonFiles !== null,
      qualifiedBranchBase: branchComparison.base, currentBranch, selectedCommitHash, selectedPr,
      turnSessionId, turnId: selectedTurn?.turnId, comparisonFiles: comparison.files, lastTurnDiffData: turnDiffData,
    },
  });
  const allReviewed = () => <MobileChangesState message={t('diffView.reviewed.allReviewed')} />;
  const workingRowsFor = working.rowsFor;
  const everyFileReviewed = shownChangeGroups.length === 0 && working.groups.length > 0;
  const workingRows = React.useMemo(() => workingRowsFor(shownChangeGroups, everyFileReviewed ? (
    <p className="px-4 py-6 text-center typography-meta text-muted-foreground">{t('diffView.reviewed.allReviewed')}</p>
  ) : null), [everyFileReviewed, shownChangeGroups, t, workingRowsFor]);
  const detailEntry: WorkingEntry = { repository: detailDirectory, section: route.type === 'diff' && route.staged ? 'staged' : 'unstaged', path: detailPath };

  const networkDialogs = (
    <>
      {publishChooser.context ? <PublishDialog context={publishChooser.context} onSelect={publishChooser.settle} /> : null}
      {publishChooser.confirmDialog}
      <ContributorDestinationDialog candidates={contributorDestination.candidates} onSelect={contributorDestination.settle} />
    </>
  );

  const nestedLabel = rootDirectory && detailDirectory.startsWith(`${rootDirectory}/`) ? detailDirectory.slice(rootDirectory.length + 1) : null;
  const repositoryName = working.headerName ? (
    <span dir="ltr" data-mobile-changes-repository className="min-w-0 max-w-[40%] shrink truncate typography-ui-label text-muted-foreground">{working.headerName}</span>
  ) : null;

  const renderListState = (state: React.ReactNode) => (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      {networkDialogs}
      <header className={cn(MOBILE_HEADER_CLASS, MOBILE_HEADER_TWO_LINE_CLASS, 'text-foreground')}>
        {onClose ? (
          <button
            type="button"
            className={MOBILE_HEADER_BUTTON_CLASS}
            aria-label={t('mobile.surface.closeAria')}
            onClick={onClose}
            style={{ touchAction: 'manipulation' }}
          >
            <Icon name="close" className="size-5" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1 px-1">
          <h2 className={MOBILE_HEADER_TITLE_CLASS}>{t('mobile.nav.changes')}</h2>
          <p className="truncate typography-micro text-muted-foreground">
            {status?.current || currentDirectory || ''}
          </p>
        </div>
        {repositoryName}
      </header>
      <div className="min-h-0 flex-1">{state}</div>
    </div>
  );

  if (!currentDirectory) {
    return renderListState(<MobileChangesState message={t('gitView.empty.selectSessionOrDirectory')} />);
  }

  if (repository.unreadable) {
    return renderListState(
      <GitRepositoryUnreadableState directory={repository.unreadable.directory} message={repository.unreadable.message} />,
    );
  }

  if (rootIsGitRepo === false && isGitRepo !== true && !working.lists) {
    if (turnFileRequest && !turnDiffError) return renderListState(<MobileChangesState loading message={t('diffView.state.loadingChanges')} />);
    return renderListState(
      <NestedRepoResolutionStates
        root={rootDirectory}
        rootIsGitRepo={rootIsGitRepo}
        resolvedIsGitRepo={isGitRepo}
        nestedRepos={nestedRepos}
        onRetryDiscovery={() => {
          if (rootDirectory) void ensureNestedRepos(rootDirectory, { force: true });
        }}
      />
    );
  }

  if (isLoadingStatus && isGitRepo === null) {
    return renderListState(<MobileChangesState loading message={t('gitView.loading.checkingRepository')} />);
  }

  if (commentUnavailablePath) {
    return (
      <MobileDiffDetail
        path={commentUnavailablePath}
        diff={null}
        fileExists
        unavailableReason="nested_repository"
        onBack={clearCommentTargets}
      />
    );
  }

  if (route.type === 'diff') {
    return (
      <MobileDiffDetail
        key={`${detailDirectory}:${route.staged}:${route.path}`}
        path={detail ? detailPath : route.path}
        diff={selectedDiff}
        staged={route.staged}
        directory={detail?.directory}
        fileExists={!detail || Boolean(selectedFileEntry)}
        unavailableReason={unavailablePath?.key === `${detailDirectory}\u0000${detailPath}` ? unavailablePath.reason : null}
        commentLabel={nestedLabel ? `${nestedLabel}/${detailPath}` : undefined}
        error={diffLoadError}
        isReviewed={isWorkingReviewed(detailEntry)}
        onToggleReviewed={() => toggleWorkingReview(detailEntry)}
        onBack={() => setRoute({ type: 'list' })}
        onRetry={() => setDiffRetryNonce((value) => value + 1)}
      />
    );
  }

  if (route.type === 'turn') {
    return (
      <MobileDiffDetail
        key={route.path}
        path={route.path}
        subtitle={navigation.turnId ? t('diffView.scope.earlierTurn') : t('diffView.scope.lastTurn')}
        diff={turnDiffData.get(route.path) ?? null}
        fileExists={turnFiles.some((file) => file.path === route.path)}
        isReviewed={comparisonReviewedPaths.has(route.path)}
        onToggleReviewed={() => toggleComparisonReview(route.path)}
        onBack={() => setRoute(LIST_ROUTE)}
      />
    );
  }

  const modeLabel = mode === 'pr' ? t(changeRequestCopy('session.githubIntegration.tabs.pullRequests', prChangeRequestTerm)) : mode === 'branch' ? t('diffView.scope.branch') : mode === 'commit' ? t('commitComparison.mode') : mode === 'turn' ? (navigation.turnId ? t('diffView.scope.earlierTurn') : t('diffView.scope.lastTurn')) : t('mobile.nav.changes');
  const sourceLabel = mode === 'branch' && branchComparison.base
    ? branchRefLabel(branchComparison.base)
    : mode === 'commit' ? selectedCommitHash?.slice(0, 8) : mode === 'pr' && selectedPr ? `#${selectedPr.number}` : null;
  if (route.type === 'walkthrough' && walkthroughTarget && currentDirectory) {
    return (
      <MobileWalkthroughScreen
        reviewContext={changeRequestReview}
        onChat={onNavigatedToChat}
        directory={currentDirectory}
        target={walkthroughTarget}
        subtitle={[working.headerName, modeLabel, sourceLabel].filter(Boolean).join(' · ')}
        revision={JSON.stringify([comparisonRevision, mode === 'pr' ? comparison.revision : 0])}
        visible={visible}
        onBack={() => setRoute(LIST_ROUTE)}
      />
    );
  }
  if (activeComparisonPath && activeComparisonDiff) {
    return (
      <ChangeRequestReviewContext.Provider value={changeRequestReview}>
      <MobileDiffDetail
        key={activeComparisonPath}
        path={activeComparisonPath}
        previousPath={comparison.files?.find((file) => file.path === activeComparisonPath)?.previousPath}
        subtitle={[modeLabel, sourceLabel].filter(Boolean).join(' · ')}
        commentOrigin={commentOrigin}
        diff={activeFullComparisonDiff ?? (activeComparisonDiff.status === 'ready' ? activeComparisonDiff.diff : null)}
        fileExists={!comparison.files || comparison.files.some((file) => file.path === activeComparisonPath)}
        isReviewed={comparisonReviewedPaths.has(activeComparisonPath)}
        onToggleReviewed={comparison.files ? () => toggleComparisonReview(activeComparisonPath) : undefined}
        error={comparison.error ?? (activeComparisonDiff.status === 'error' ? activeComparisonDiff.message : null)}
        targetLine={commentTarget && commentTarget.sourceKey === comparison.key && commentTarget.path === activeComparisonPath
          ? { line: commentTarget.line, side: commentTarget.side, nonce: commentTarget.nonce }
          : null}
        onTargetReached={onCommentTargetDone}
        onBack={() => { clearCommentTargets(); setRoute(LIST_ROUTE); }}
        onRetry={() => {
          if (comparison.error) void comparison.refresh();
          setComparisonRetry((value) => value + 1);
        }}
        onExpandContextRequest={activeComparisonDiff.status === 'ready'
          ? (request) => setContextExpansion({ source: activeComparisonDiff, request })
          : undefined}
        pendingContextExpansion={pendingContextExpansion}
        contextLoading={pendingContextExpansion !== null && !activeFullComparisonDiff}
      />
      </ChangeRequestReviewContext.Provider>
    );
  }

  const renderComparison = () => {
    if (mode === 'pr' && prComparison.diffUnavailable) return <ChangeRequestDiffUnavailable provider={prComparison.provider} className="h-full" />;
    if (mode === 'pr' && !selectedPr) return <MobileChangesState loading={prComparison.loading} message={prComparison.error ?? (prComparison.loading
      ? t(changeRequestCopy('session.githubPrPicker.loading.pullRequests', prChangeRequestTerm))
      : t(changeRequestCopy('pullRequestComparison.select', prChangeRequestTerm)))} />;
    if (mode === 'branch' && !branchComparison.base) {
      return <MobileChangesState
        loading={!branchComparison.resolved}
        message={branchComparison.resolved ? t('gitView.pr.toast.baseBranchRequired') : t('diffView.branch.resolvingBase')}
      />;
    }
    if (mode === 'commit' && !selectedCommitHash) {
      return <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        {commitComparison.loading && <Icon name="loader-4" className="size-5 animate-spin text-muted-foreground" />}
        <p className="typography-ui-label text-muted-foreground">{commitComparison.loading ? t('diffView.state.loadingChanges') : commitComparison.error ?? t('commitComparison.noCommits')}</p>
        {commitComparison.error && <Button variant="outline" size="lg" onClick={() => void commitComparison.refresh()}>{t('diffView.actions.retry')}</Button>}
      </div>;
    }
    if (comparison.error) {
      return <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="typography-ui-label font-medium">{t('diffView.state.failedToLoadDiff')}</p>
        <p className="typography-meta text-muted-foreground">{comparison.error}</p>
        <Button variant="outline" size="lg" onClick={() => void comparison.refresh()}>{t('diffView.actions.retry')}</Button>
      </div>;
    }
    if (!comparisonFiles) return <MobileChangesState loading message={t('diffView.state.loadingChanges')} />;
    if (comparisonFiles.length === 0) {
      return <MobileChangesState icon={mode === 'branch'} message={mode === 'pr' ? t('walkthrough.blocked.emptyDiff.description') : mode === 'commit'
        ? t('commitComparison.emptyDiff')
        : t('diffView.branch.empty', { base: sourceLabel ?? '' })} />;
    }
    const shownFiles = unreviewedOnly ? comparisonFiles.filter((file) => !comparisonReviewedPaths.has(file.path)) : comparisonFiles;
    if (shownFiles.length === 0) return allReviewed();
    return <MobileComparisonFileList files={shownFiles} memoryKey={listKey} memoryReady={listReady} onSelect={(path) => {
      if (comparison.key) setRoute({ type: 'comparison', path, sourceKey: comparison.key });
    }} />;
  };

  const renderTurn = () => {
    if (turnDiffError) {
      return <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="typography-ui-label font-medium">{t('diffView.state.failedToLoadDiff')}</p>
        <p className="typography-meta text-muted-foreground">{turnDiffError}</p>
        <Button variant="outline" size="lg" onClick={retryTurnDiff}>{t('diffView.actions.retry')}</Button>
      </div>;
    }
    if ((!hasTurnData || turnFileRequest) && turnSessionId) return <MobileChangesState loading message={t('diffView.state.loadingChanges')} />;
    if (turnFiles.length === 0) return <MobileChangesState message={t('diffView.state.noLastTurnChanges')} />;
    const shownFiles = unreviewedOnly ? turnFiles.filter((file) => !comparisonReviewedPaths.has(file.path)) : turnFiles;
    if (shownFiles.length === 0) return allReviewed();
    return <MobileComparisonFileList files={shownFiles} memoryKey={listKey} memoryReady={listReady} onSelect={(path) => setRoute({ type: 'turn', path })} />;
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      {networkDialogs}
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-edge px-3 py-2">
        {onClose ? (
          <button
            type="button"
            className={MOBILE_HEADER_BUTTON_CLASS}
            aria-label={t('mobile.surface.closeAria')}
            onClick={onClose}
            style={{ touchAction: 'manipulation' }}
          >
            <Icon name="close" className="size-5" />
          </button>
        ) : null}
        <DropdownMenu open={modeMenuOpen} onOpenChange={setModeMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className={dropdownTriggerVariants({ size: 'mobile' })} data-mobile-comparison-trigger aria-label={t('diffView.scope.selectorAria')}>
              <span>{mode === 'pr' && prChangeRequestTerm === 'pullRequest' ? 'PR' : mode === 'pr' && prChangeRequestTerm === 'mergeRequest' ? 'MR' : modeLabel}</span>
              <Icon name="arrow-down-s" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup value={mode === 'turn' && navigation.turnId ? 'historical-turn' : mode} onValueChange={(value) => {
              if (value === 'working' || value === 'turn' || value === 'branch' || value === 'commit' || value === 'pr') changeMode(value);
            }}>
              <DropdownMenuRadioItem value="working" className="min-h-8 items-center">{t('mobile.nav.changes')}</DropdownMenuRadioItem>
              {mode === 'turn' && navigation.turnId && (
                <DropdownMenuRadioItem value="historical-turn" className="min-h-8 items-center">{t('diffView.scope.earlierTurn')}</DropdownMenuRadioItem>
              )}
              <DropdownMenuRadioItem value="turn" className="min-h-8 items-center">{t('diffView.scope.lastTurn')}</DropdownMenuRadioItem>
              {showBranchOption && <DropdownMenuRadioItem value="branch" className="min-h-8 items-center">{t('diffView.scope.branch')}</DropdownMenuRadioItem>}
              <DropdownMenuRadioItem value="commit" className="min-h-8 items-center">{t('commitComparison.mode')}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="pr" className="min-h-8 items-center">{t(changeRequestCopy('session.githubIntegration.tabs.pullRequests', prChangeRequestTerm))}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {repositoryName}
        {(mode === 'working' ? working.groups.length > 0 : Boolean(comparisonOrder?.length)) && (
          <UnreviewedFilesToggle enabled={unreviewedOnly} onChange={setUnreviewedOnly} />
        )}
        {visible && mode === 'branch' && (
          <BranchComparisonSelector mobile key={JSON.stringify([ownerKey, currentDirectory, currentBranch])}
            branches={branches?.all ?? []} defaultBranches={branches?.defaultBranches} primaryRemote={binding.contexts[0]?.primaryRemote} currentBranch={currentBranch} base={branchComparison.base}
            automatic={branchComparison.source !== 'chosen'}
            onSelect={(base) => { commentJump.leave(); if (currentBranch) setBaseOverride(currentDirectory, currentBranch, base); }}
            onSelectAutomatic={() => { commentJump.leave(); if (currentBranch) clearBaseOverride(currentDirectory, currentBranch); }} />
        )}
        {visible && mode === 'commit' && (
          <CommitComparisonSelector mobile key={JSON.stringify([ownerKey, currentDirectory, currentBranch])}
            commits={commitComparison.commits} selectedHash={selectedCommitHash}
            loading={commitComparison.loading} error={commitComparison.error}
            onSelect={(commit) => { commentJump.done(); chooseCommit(commit); }} onRefresh={() => void commitComparison.refresh()} />
        )}
        {visible && mode === 'pr' && <>
          <PullRequestComparisonSelector mobile key={JSON.stringify([ownerKey, currentDirectory, currentBranch])} comparison={prComparison} />
          {selectedPr && <Button variant="ghost" size="sm" disabled={comparison.loading} aria-busy={comparison.loading} aria-label={t('session.githubIssuePicker.actions.refresh')}
            onClick={() => void comparison.refresh()}><Icon name="refresh" className={cn('size-4', comparison.loading && 'animate-spin')} /></Button>}
        </>}
        {walkthroughTarget && (
          <Button
            variant="ghost"
            size="icon"
            className="ms-auto shrink-0"
            onClick={() => setRoute({ type: 'walkthrough' })}
            aria-label={t('walkthrough.action.open')}
            title={t('walkthrough.action.open')}
            style={{ touchAction: 'manipulation' }}
          >
            <Icon name="route" className="size-5" />
          </Button>
        )}
        {visible && mode === 'pr' && changeRequestReview && reviewProvider ? (
          <ReviewSubmitButton review={changeRequestReview} provider={reviewProvider} className={walkthroughTarget ? undefined : 'ms-auto'} />
        ) : null}
        {mode === 'working' && currentSessionId && (status?.files?.length ?? 0) > 0 ? (
          <Button
            variant="outline"
            className={cn('shrink-0', !walkthroughTarget && 'ms-auto')}
            disabled={reviewFlow.submitting} aria-busy={reviewFlow.submitting}
            onClick={() => setReviewDialogOpen(true)}
            aria-label={t('diffView.actions.reviewAria')}
            style={{ touchAction: 'manipulation' }}
          >
            <Icon name={reviewFlow.submitting ? 'loader-4' : 'search-eye'} className={cn('size-4', reviewFlow.submitting && 'animate-spin')} />
            {t('chat.work.reviewHint.aiReview')}
          </Button>
        ) : null}
      </header>
      <ReviewFlowDialog
        open={reviewDialogOpen}
        onOpenChange={setReviewDialogOpen}
        projectDirectory={rootDirectory || null}
        submitting={reviewFlow.submitting}
        onConfirm={reviewFlow.start}
      />
      {mode === 'working' && isGitRepo === true && (
        <div className="flex shrink-0 items-center gap-2 px-3 py-2">
          <div className="min-w-0 flex-1">
            <BranchSelector
              currentBranch={status?.current}
              localBranches={localBranches}
              remoteBranches={remoteBranches}
              branchInfo={branches?.branches}
              currentBranchAhead={status?.ahead}
              onCheckout={(branch) => void handleCheckoutBranch(branch)}
              onCreate={handleCreateBranch}
              disabled={isLoadingStatus}
              directory={currentDirectory}
              switchBlockedNotice={(status?.files?.length ?? 0) > 0 ? t('gitView.branch.switchBlockedNotice') : null}
            />
          </div>
          <IdentityDropdown
            activeProfile={activeIdentityProfile}
            quiet
            identities={availableIdentities}
            attention={identityAttention}
            triggerClassName="max-w-[10rem] shrink [&_.git-identity-label]:hidden sm:[&_.git-identity-label]:inline"
            onOpen={() => void refreshIdentityAccounts(sourceControl, gitIdentityProfiles.map((profile) => profile.account))}
            onSelect={(profile) => void handleApplyIdentity(profile)}
            isApplying={isApplyingIdentity}
            onConfigure={() => setRepositoryConfigurationOpen(true)}
            applicability={(identity) => {
              const remote = binding.read?.repository.remotes.find((entry) => entry.name === bindingRemoteName);
              return remote ? identityApplicability(identity, repositoryRemoteTraits(remote), instanceSshHosts) : { applicable: true };
            }}
          />
          <GitPanelSyncActions
            syncAction={operationRecovery.entry?.executing ? syncAction : null}
            remotes={remotesIn(currentDirectory) ?? NO_REMOTES}
            onFetch={(remote) => void handleSyncAction('fetch', remote)}
            onPull={(remote) => void handleSyncAction('pull', remote)}
            onSync={(remote) => void handleSyncAction('sync', remote)}
            onPublish={() => void handleSyncAction('publish')}
            onChooseSyncTargets={() => void handleSyncAction('sync', undefined, true)}
            currentBranch={status?.current}
            hasTracking={Boolean(status?.tracking)}
            disabled={isLoadingStatus || operationRecovery.blocked}
            aheadCount={status?.ahead ?? 0}
            behindCount={status?.behind ?? 0}
            trackingRemoteName={status?.tracking?.split('/')[0]}
            trackingBranch={status?.tracking}
            hasUncommittedChanges={hasUncommittedTrackedChanges(changeEntries)}
            choosesPushDestination={choosesPushDestination}
          />
        </div>
      )}
      <RepositoryConfigurationDialog
        open={isRepositoryConfigurationOpen}
        onOpenChange={setRepositoryConfigurationOpen}
        directory={currentDirectory}
      />
      <GitOperationStatus className="mx-3 mt-3" entry={operationRecovery.entry} onRefresh={() => void operationRecovery.refresh(() => refreshAfterGitAction({ force: true }))} onCancel={() => void operationRecovery.cancel()} />
      {mode === 'working' && (
        <InProgressOperationBanner
          mergeInProgress={status?.mergeInProgress}
          rebaseInProgress={status?.rebaseInProgress}
          onContinue={handleContinueOperation}
          onAbort={() => abortOperation(mergeInProgress ? 'merge' : 'rebase')}
          onResolveWithAI={handleResolveWithAIFromBanner}
          conflictCount={conflictCount}
          isLoading={syncAction !== null || commitAction !== null}
        />
      )}
      {mode === 'turn' ? (
        <div className="min-h-0 flex-1">{renderTurn()}</div>
      ) : mode !== 'working' ? (
        <div className="min-h-0 flex-1">{renderComparison()}</div>
      ) : working.lists || working.groups.length > 0 ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-hidden px-2 pt-1">
            {everyFileReviewed && !working.lists ? allReviewed() : <ChangesPanel
              groups={shownChangeGroups}
              rowsBefore={workingRows?.before}
              rowsAfter={workingRows?.after}
              revertIn={working.revertIn}
              diffStats={status?.diffStats}
              revertingPaths={NO_REVERTING_PATHS}
              onRevertAll={unreviewedOnly ? undefined : working.revertAll}
              isRevertingAll={working.isRevertingAll}
              headerBackgroundClassName="bg-transparent"
              onVisiblePathsChange={setVisibleChangePaths}
              memoryKey={listKey}
              memoryReady={listReady}
            />}
          </div>
          {isGitRepo === true && <div data-keyboard-rider="" className="oc-mobile-commit-bar shrink-0 border-t border-edge-muted bg-background px-4 py-3">
            <CommitSection
              directory={currentDirectory}
              stagedCount={stagedChangeEntries.length}
              onCommitMessageChange={setCommitMessage}
              onInsertHighlights={handleInsertHighlights}
              onGenerateMessage={() => void commitBox.generate()}
              isGeneratingMessage={commitBox.isGeneratingMessage}
              onCommit={(origin) => void commitBox.commit({ pushAfter: false, origin })}
              onCommitAndPush={(origin) => void commitBox.commit({ pushAfter: true, origin })}
              commitAction={commitAction}
              networkOperationBlocked={operationRecovery.blocked}
              repositoryName={working.activeName}
              gitmojiEnabled={false}
              onOpenGitmojiPicker={() => {}}
            />
          </div>}
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <MobileCleanState />
        </div>
      )}
      {conflict.directory && (
        <ConflictDialog
          open={conflictDialogOpen}
          onOpenChange={setConflictDialogOpen}
          conflictFiles={conflict.files}
          directory={conflict.directory}
          operation={conflict.operation}
          onAbort={() => void abortOperation(conflict.operation, conflict.directory)}
          onNavigatedToChat={onNavigatedToChat}
        />
      )}
      <DirtyBranchSwitchDialog
        open={pendingDirtySwitchBranch !== null}
        onOpenChange={(open) => { if (!open) setPendingDirtySwitchBranch(null); }}
        targetBranch={pendingDirtySwitchBranch ?? ''}
        changedFileCount={status?.files?.length ?? 0}
        onCommitAndSwitch={(message, pushAfter) => commitAndSwitchBranch(message, pushAfter, {
          branch: pendingDirtySwitchBranch,
          directory: currentDirectory,
          sourceBranch: status?.current ?? null,
          git,
          push: async (_directory, _branch, isCurrentVisit) => {
            const executePush = await publishChooser.prepare('push', { isCurrentVisit });
            await executePush();
            return t('gitView.publish.succeeded');
          },
          toast,
          t,
          refresh: (isCurrentVisit) => refreshStatusAndBranches(true, isCurrentVisit),
          closeDialog: () => setPendingDirtySwitchBranch(null),
          performCheckout,
        })}
        onGenerateMessage={async () => {
          if (!currentDirectory) return '';
          const paths = (status?.files ?? []).map((file) => file.path).sort();
          const { message } = await generateCommitMessage(currentDirectory, paths);
          return message.subject?.trim() ?? '';
        }}
        onRevertAndSwitch={() => revertAndSwitchBranch({
          branch: pendingDirtySwitchBranch,
          directory: currentDirectory,
          revertAll: () => working.revertAll((status?.files ?? []).map((file) => file.path)),
          git,
          toast,
          t,
          closeDialog: () => setPendingDirtySwitchBranch(null),
          performCheckout,
        })}
      />
    </div>
  );
};

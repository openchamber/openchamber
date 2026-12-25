import React from "react";
import { useShallow } from "zustand/react/shallow";

import { useReviewFlowStart } from "@/components/session/useReviewFlowStart";
import { useDiffViewEditor } from "@/components/views/diffView/useDiffViewEditor";
import { useContributorDestinationChooser } from "@/components/views/git/contributorDestination";
import { usePerRepository } from "@/components/views/git/useCommitBox";
import { useGitOperationRecovery } from "@/components/views/git/useGitOperationRecovery";
import { useLastTurnDiff } from "@/components/views/useLastTurnDiff";
import { useDetectedWorktreeMetadata } from "@/hooks/useDetectedWorktreeRoot";
import { useGitmojiList } from "@/hooks/useGitmojiList";
import { useProjectRepositories } from "@/hooks/useProjectRepositories";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { useWorktreeBootstrapPending } from "@/hooks/useWorktreeBootstrapPending";
import type { GitIdentityProfile } from "@/lib/api/types";
import { getGitWorktreeBootstrapStatus } from "@/lib/gitApi";
import { useI18n } from "@/lib/i18n";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { normalizePath } from "@/lib/pathNormalization";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "@/lib/runtime-switch";
import { identityApplicability, type IdentityApplicability } from "@/lib/source-control/applyIdentity";
import { instanceSshHostsFrom, repositoryRemoteTraits } from "@/lib/source-control/identity";
import { useChangeRequestTerm, useSourceControlProviders } from "@/lib/source-control/providers/registry";
import { useRepositoryBinding } from "@/lib/source-control/repository-binding";
import { hasConfigChangedGrant } from "@/lib/source-control/types";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import { findWorktreeHoldingDirectory } from "@/lib/worktrees/worktreePaths";
import { getRootBranch } from "@/lib/worktrees/worktreeStatus";
import { useConfigStore } from "@/stores/useConfigStore";
import { getFreshestSourceControlStatusForBranch, useGitHubPrStatusStore } from "@/stores/useGitHubPrStatusStore";
import { useGitIdentitiesStore } from "@/stores/useGitIdentitiesStore";
import { useGitBranches, useGitIdentity, useGitLoadingStatus, useGitLog, useGitStatus, useGitStore, useIsGitRepo } from "@/stores/useGitStore";
import { getSourceControlAuthKey, getSourceControlReadContextAuthState, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { getSessionWorktreeRepairActions } from "@/sync/session-worktree-contract";
import { useSessionWorktreeStore } from "@/sync/session-worktree-store";

import type { GitViewModelOptions } from "../useGitViewModel";
import type { SyncAction } from "./gitViewModelTypes";
import { useGitPublishChooser } from "./useGitPublishChooser";
import { useRepositoryRemotes } from "./useRepositoryRemotes";
import { useUnifiedGitPanel } from "./useUnifiedGitPanel";

export function useGitViewContext({ directory, isActive, confirm, diffScope, onDiffScopeChange, targetFilePath, celebration }: { directory: GitViewModelOptions["directory"]; isActive: GitViewModelOptions["isActive"]; confirm: GitViewModelOptions["confirm"]; diffScope: Exclude<GitViewModelOptions["diffScope"], undefined>; onDiffScopeChange: GitViewModelOptions["onDiffScopeChange"]; targetFilePath: Exclude<GitViewModelOptions["targetFilePath"], undefined>; celebration: GitViewModelOptions["celebration"] }) {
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

  return {
    repositoriesOwner, currentDirectory, handleViewChangeDiff, setSelectedWorkingEntry, dropFocusRequest, gitDirectory,
    authoritativeProjectRoot, worktreeMetadata, status, currentSessionId, t, loadProfiles, loadGlobalIdentity,
    loadDefaultGitIdentityId, setActiveDirectory, ensureAll, git, fetchStatus, fetchBranches, fetchLog, logMaxCountLocal,
    fetchIdentity, isGitRepo, defaultGitIdentityId, autoAppliedDefaultRef, beginIdentityApply, endIdentityApply, visibleChangePaths,
    prefetchDiffs, operationRecovery, setSyncActionIn, publishChooser, sourceControl, refreshRemotes, settingsGitmojiEnabled,
    gitmojiEmojis, commitCelebration, worktreeAttachment, bindingRemoteName, branches, remotes, binding, rootBranchHint, profiles,
    globalIdentity, currentIdentity, isLoading, syncAction, log, setIsStashesDialogOpen, setIsGitmojiPickerOpen, bumpIndexRevision,
    expandedWorkingKeys, setExpandedWorkingKeys, requestWalkthroughTarget, openContextPanelTab, panelDirectory, openEditorAtWorking,
    diffLayoutPreference, isMobile, setRepositoryConfigurationOpen, refreshIdentityAccounts, setReviewDialogOpen,
    contributorDestination, normalizedCurrentBootstrapDirectory, setPostBootstrapRefresh, runtime, onLayout, setRootRef, draftSpace,
    shouldHideGitState, postBootstrapRefreshFailed, unreadable, rootIsGitRepo, nestedRepos, ensureNestedRepos, repairActions,
    activeScope, handleScopeChange, isWide, focusRequest, repositoryOptions, sourceControlIdentities, sourceControlProviders,
    isSettingIdentity, identityAttention, identityApplicabilityOf, reviewFlowSubmitting, prChipStatus, unreviewedOnly,
    setUnreviewedOnly, getWorkingLayoutForFile, diffWrapLines, setDiffWrapLines, diffHideWhitespace, setDiffHideWhitespace,
    handleHeaderLayoutChange, handleToggleWorkingEntryExpanded, selectedWorkingEntry, openingEditor, lastTurnCount,
    prChangeRequestTerm, isRepositoryConfigurationOpen, reviewDialogOpen, handleStartReviewFlow, isStashesDialogOpen,
    isGitmojiPickerOpen,
  };
}

export type GitViewContext = ReturnType<typeof useGitViewContext>;

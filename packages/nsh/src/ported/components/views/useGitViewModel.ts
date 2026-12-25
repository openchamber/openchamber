import React from 'react';
import type { PendingDiffScope } from '@/stores/useUIStore';
import type { CommitConflictResult } from '@/components/views/git/useCommitActions';
import type { DiffData } from '@/components/views/diffView/types';
import type { WalkthroughTarget } from '@/lib/walkthrough/types';
import { isVSCodeRuntime } from '@/lib/desktop';
import { entryOf } from '@/components/views/git/workingChangeGroups';
import { workingEntryKey } from '@/components/views/git/workingEntry';
import { generateCommitMessage as generateSessionCommitMessage } from '@/lib/gitApi';
import { runContributorAwarePush } from '@/lib/boundGitNetworkOperation';
import type { ConfirmRequest } from '../../../ui/confirm-dialog';
import { withRepositorySshHostNames } from '@/lib/source-control/identity';
import { dirtySwitchPushTarget } from '@/components/views/git/dirtySwitchPushTarget';
import { commitAndSwitchBranch, revertAndSwitchBranch } from '@/components/views/git/switchBranch';
import { toast } from '@/components/ui';
import type { useCommitCelebration } from '@/components/views/git/useCommitCelebration';

import { useGitHeaderActions } from "./git/useGitHeaderActions";
import { useGitViewContext } from "./git/useGitViewContext";
import { useGitViewChanges } from "./git/useGitViewChanges";
import { useGitViewBranches } from "./git/useGitViewBranches";
import { useGitViewOperations } from "./git/useGitViewOperations";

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
  const context = useGitViewContext({ directory, isActive, confirm, diffScope, onDiffScopeChange, targetFilePath, celebration });
  const {
    repositoriesOwner, currentDirectory, dropFocusRequest, gitDirectory, worktreeMetadata, status, currentSessionId, t, git,
    fetchStatus, fetchBranches, fetchLog, logMaxCountLocal, isGitRepo, operationRecovery, publishChooser, sourceControl,
    settingsGitmojiEnabled, gitmojiEmojis, branches, remotes, binding, profiles, isLoading, syncAction, setIsStashesDialogOpen,
    setIsGitmojiPickerOpen, bumpIndexRevision, expandedWorkingKeys, setExpandedWorkingKeys, requestWalkthroughTarget,
    openContextPanelTab, panelDirectory, openEditorAtWorking, diffLayoutPreference, isMobile, setRepositoryConfigurationOpen,
    refreshIdentityAccounts, setReviewDialogOpen, contributorDestination, normalizedCurrentBootstrapDirectory, setPostBootstrapRefresh,
    runtime, onLayout, setRootRef, draftSpace, shouldHideGitState, postBootstrapRefreshFailed, unreadable, rootIsGitRepo, nestedRepos,
    ensureNestedRepos, repairActions, activeScope, handleScopeChange, isWide, focusRequest, repositoryOptions, sourceControlIdentities,
    sourceControlProviders, isSettingIdentity, identityAttention, identityApplicabilityOf, reviewFlowSubmitting, prChipStatus,
    unreviewedOnly, setUnreviewedOnly, getWorkingLayoutForFile, diffWrapLines, setDiffWrapLines, diffHideWhitespace,
    setDiffHideWhitespace, handleHeaderLayoutChange, handleToggleWorkingEntryExpanded, selectedWorkingEntry, openingEditor,
    lastTurnCount, prChangeRequestTerm, isRepositoryConfigurationOpen, reviewDialogOpen, handleStartReviewFlow, isStashesDialogOpen,
    isGitmojiPickerOpen,
  } = context;
  const changes = useGitViewChanges(context, { isActive, onGenerated });
  const {
    refreshStatusAndBranches, stagedChangeEntries, refreshLog, setPendingDirtySwitchBranch, setGitmojiSearch, openConflictDialog,
    clearConflictState, setStashDialogOpen, conflict, setConflictDialogOpen, stashRetry, changeGroups, changeEntries, handleSyncAction,
    setIsUpdateBranchDialogOpen, setIsIntegrateCommitsDialogOpen, selectHeaderRepository, pendingDirtySwitchBranch, revertPaths,
    picksByHand, repositoryListing, hasPendingIndexMutation, activeRepositoryName, headerRepositoryName, pickerRepositories,
    allRepositoryDirectories, removingRemoteName, refreshAfterGitAction, workingDiffStatsOf, handleRevertAll, handleRevertDirectory,
    contentRevisionOf, selectWorkingEntry, revealWorkingEntry, showAllRepositories, setShowAllRepositories, handleCopyCommitHash,
    historyBranchDivider, isUpdateBranchDialogOpen, branchOperation, operationLogs, isIntegrateCommitsDialogOpen, integrateRefreshKey,
    gitmojiSearch, conflictDialogOpen, stashDialogOpen,
  } = changes;

  const branchState = useGitViewBranches(context, changes, { isActive });
  const {
    setCommitMessage, handleRemoveRemote, handleCheckoutBranch, handleCreateBranch, handleRenameBranch, handleApplyIdentity,
    performCheckout, subjectWithGitmoji, stagedCount, commitMessage, generatedHighlights, handleGenerateCommitMessage,
    isGeneratingMessage, handleCommit, commitAction, localBranches, remoteBranches, activeIdentityProfile, availableIdentities,
    canShowBranchWorkflows, integrateCommitsProps, integrateConflicts, branchIntegrationRemoteBranches, updateTargetBranch, isBusy,
    defaultTargetBranch,
  } = branchState;

  const operations = useGitViewOperations(context, branchState, changes);
  const {
    handleInsertHighlights, openStashes, handleContinueOperation, handleAbortOperation, handleResolveWithAIFromBanner, conflictCount,
    handleMerge, handleRebase, handleOperationComplete, handleSelectGitmoji, handleAbortConflict, handleStashAndRetry,
  } = operations;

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
    onCommitAndSwitch: (message: string, pushAfter: boolean) => commitAndSwitchBranch(message, pushAfter, {
      branch: pendingDirtySwitchBranch,
      directory: gitDirectory,
      sourceBranch: status?.current ?? null,
      git,
      push: async (directory, sourceBranch, isCurrentVisit) => {
        if (!sourceBranch) throw new Error(t('mobile.changes.noRemote'));
        const knownRemoteNames = binding.read?.repository.remotes.map((entry) => entry.name)
          ?? remotes.map((entry) => entry.name);
        const target = dirtySwitchPushTarget(sourceBranch, status?.tracking, knownRemoteNames, binding.contexts[0]?.primaryRemote ?? knownRemoteNames[0] ?? null);
        if (!target) throw new Error(t('mobile.changes.noRemote'));
        await runContributorAwarePush({
          directory,
          branch: sourceBranch,
          remoteName: target.remoteName,
          sourceControl,
          git,
          choose: contributorDestination.choose,
          destinationRef: target.destinationRef,
          isCurrentVisit,
        });
        return t('gitView.toast.pushedToUpstream', { name: target.remoteName });
      },
      afterCommit: bumpIndexRevision,
      toast,
      t,
      refresh: async (isCurrentVisit) => {
        await refreshStatusAndBranches(true, isCurrentVisit);
        if (isCurrentVisit()) await refreshLog();
      },
      closeDialog: () => setPendingDirtySwitchBranch(null),
      performCheckout,
    }),
    onGenerateMessage: async () => {
      if (!gitDirectory) return '';
      const paths = (status?.files ?? []).map((file) => file.path).sort();
      const { message } = await generateSessionCommitMessage(gitDirectory, paths);
      return subjectWithGitmoji(message.subject?.trim() ?? '');
    },
    onRevertAndSwitch: () => revertAndSwitchBranch({
      branch: pendingDirtySwitchBranch,
      directory: gitDirectory,
      revertAll: (directory) => revertPaths(directory, (status?.files ?? []).map((file) => file.path), { everything: true, scope: 'all' }),
      git,
      toast,
      t,
      closeDialog: () => setPendingDirtySwitchBranch(null),
      performCheckout,
    }),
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

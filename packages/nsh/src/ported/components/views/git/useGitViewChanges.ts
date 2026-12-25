import React from "react";

import { toast } from "@/components/ui";
import { isStagedStatusFile } from "@/components/views/diffView/diffData";
import type { OperationLogEntry } from "@/components/views/git/BranchIntegrationSection";
import { isConflictedStatusFile } from "@/components/views/git/changeStatus";
import { gitRequestErrorMessage } from "@/components/views/git/gitRequestErrorMessage";
import { useGitPanelRepositories } from "@/components/views/git/useGitPanelRepositories";
import {
  BoundGitNetworkOperationError,
  describeGitSyncOutcome,
  GitOperationResultError,
  runBoundGitNetworkOperation,
  type GitSyncOutcome,
} from "@/lib/boundGitNetworkOperation";
import { copyTextToClipboard } from "@/lib/clipboard";
import type { GitRemote } from "@/lib/gitApi";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { PendingGitOperationError } from "@/lib/source-control/git-operation-recovery";

import type { GitViewModelOptions } from "../useGitViewModel";
import {
  GIT_DIFF_PRIORITY_BASELINE_LIMIT,
  GIT_DIFF_PRIORITY_PREFETCH_LIMIT,
  storedConflictSchema,
  type BranchOperation,
  type HistoryBranchDivider,
  type SyncAction,
} from "./gitViewModelTypes";
import type { GitViewContext } from "./useGitViewContext";

export function useGitViewChanges(context: GitViewContext, { isActive, onGenerated }: { isActive: GitViewModelOptions["isActive"]; onGenerated: GitViewModelOptions["onGenerated"] }) {
  const {
    repositoriesOwner, currentDirectory, handleViewChangeDiff, setSelectedWorkingEntry, dropFocusRequest, gitDirectory,
    authoritativeProjectRoot, worktreeMetadata, status, currentSessionId, t, loadProfiles, loadGlobalIdentity,
    loadDefaultGitIdentityId, setActiveDirectory, ensureAll, git, fetchStatus, fetchBranches, fetchLog, logMaxCountLocal,
    fetchIdentity, isGitRepo, defaultGitIdentityId, autoAppliedDefaultRef, beginIdentityApply, endIdentityApply, visibleChangePaths,
    prefetchDiffs, operationRecovery, setSyncActionIn, publishChooser, sourceControl,
  } = context;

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
    async (showErrors = true, isCurrentVisit?: () => boolean) => {
      if (!gitDirectory) return;

      try {
        await Promise.all([
          fetchStatus(gitDirectory, git),
          fetchBranches(gitDirectory, git),
        ]);
      } catch (err) {
        if (showErrors && isCurrentVisit?.() !== false) {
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

  return {
    setRemovingRemoteName, refreshStatusAndBranches, stagedChangeEntries, describeResult, setIntegrateRefreshKey,
    scrollActionPanelToBottom, refreshLog, setPendingDirtySwitchBranch, refreshIdentity, repoRootForIntegrate,
    sourceBranchForIntegrate, shouldShowIntegrateCommits, setHistoryBranchDivider, setGitmojiSearch, setOperationLogs,
    setBranchOperation, openConflictDialog, clearConflictState, setStashRetry, setStashDialogOpen, conflict, setConflict,
    setConflictDialogOpen, stashRetry, changeGroups, changeEntries, handleSyncAction, setIsUpdateBranchDialogOpen,
    setIsIntegrateCommitsDialogOpen, selectHeaderRepository, pendingDirtySwitchBranch, revertPaths, picksByHand, repositoryListing,
    hasPendingIndexMutation, activeRepositoryName, headerRepositoryName, pickerRepositories, allRepositoryDirectories,
    removingRemoteName, refreshAfterGitAction, workingDiffStatsOf, handleRevertAll, handleRevertDirectory, contentRevisionOf,
    selectWorkingEntry, revealWorkingEntry, showAllRepositories, setShowAllRepositories, handleCopyCommitHash, historyBranchDivider,
    isUpdateBranchDialogOpen, branchOperation, operationLogs, isIntegrateCommitsDialogOpen, integrateRefreshKey, gitmojiSearch,
    conflictDialogOpen, stashDialogOpen,
  };
}

export type GitViewChanges = ReturnType<typeof useGitViewChanges>;

import React from "react";

import { toast } from "@/components/ui";
import { isStagedStatusFile } from "@/components/views/diffView/diffData";
import { resolveBranchIntegrationRef, type BranchIntegrationTarget } from "@/components/views/git/branchIntegration";
import type { OperationLogEntry } from "@/components/views/git/BranchIntegrationSection";
import { isConflictedStatusFile } from "@/components/views/git/changeStatus";
import { createRetryStash, type RetryStash } from "@/components/views/git/retryStash";
import { BoundGitNetworkOperationError, runBoundGitNetworkOperation } from "@/lib/boundGitNetworkOperation";
import { useGitStore } from "@/stores/useGitStore";

import type { BranchOperation } from "./gitViewModelTypes";
import type { GitViewBranches } from "./useGitViewBranches";
import type { GitViewChanges } from "./useGitViewChanges";
import type { GitViewContext } from "./useGitViewContext";

export function useGitViewOperations(context: GitViewContext, branchState: GitViewBranches, changes: GitViewChanges) {
  const {
    setIsStashesDialogOpen, setIsGitmojiPickerOpen, gitDirectory, operationRecovery, status, git, sourceControl, t, fetchStatus,
    fetchBranches, fetchLog, logMaxCountLocal, bumpIndexRevision,
  } = context;
  const { clearGeneratedHighlights, setCommitMessage } = branchState;
  const {
    setGitmojiSearch, setOperationLogs, setBranchOperation, openConflictDialog, clearConflictState, refreshStatusAndBranches,
    refreshLog, setStashRetry, setStashDialogOpen, conflict, setConflict, setConflictDialogOpen, stashRetry,
  } = changes;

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
      let restoreAttempted = false;
      const restoreStash = async (hash: string) => {
        restoreAttempted = true;
        try {
          const drop = await retry.restore(hash);
          if (drop.dropped) return true;
          toast.warning(t('gitView.toast.stashedRestored'), {
            description: drop.error instanceof Error ? drop.error.message : t('gitView.stashes.toast.dropFailed'),
          });
        } catch (applyErr) {
          toast.error(applyErr instanceof Error ? applyErr.message : t('gitView.toast.restoreStashFailed'));
        } finally {
          bumpIndexRevision(directory);
        }
        return false;
      };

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

        if (restoreAfter && operationSucceeded && stash.pending && stash.hash && await restoreStash(stash.hash)) {
          toast.success(t('gitView.toast.stashedRestored'));
        }

        await Promise.all([fetchStatus(directory, git), fetchBranches(directory, git)]);
        await fetchLog(directory, git, logMaxCountLocal);
      } catch (err) {
        if (restoreAfter && !restoreAttempted && stash.pending && stash.hash) await restoreStash(stash.hash);
        throw err;
      } finally {
        if (restoreAfter && !restoreAttempted && stash.pending) toast.info(t('gitView.toast.restoreStashManually'));
      }
    },
    [bumpIndexRevision, git, stashRetry, fetchStatus, fetchBranches, fetchLog, logMaxCountLocal, t]
  );

  return {
    handleInsertHighlights, openStashes, handleContinueOperation, handleAbortOperation, handleResolveWithAIFromBanner, conflictCount,
    handleMerge, handleRebase, handleOperationComplete, handleSelectGitmoji, handleAbortConflict, handleStashAndRetry,
  };
}

export type GitViewOperations = ReturnType<typeof useGitViewOperations>;

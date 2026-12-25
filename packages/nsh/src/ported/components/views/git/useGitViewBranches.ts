import React from "react";

import { toast } from "@/components/ui";
import { deriveBaseBranch } from "@/components/views/git/baseBranch";
import { createRemoteBranchIntegrationTargets, type BranchIntegrationRemoteBranch } from "@/components/views/git/branchIntegration";
import { activeAuthor, offeredAuthors } from "@/components/views/git/gitAuthors";
import { formatGitMutationBlockingReason } from "@/components/views/git/gitRequestErrorMessage";
import { checkoutAndReport } from "@/components/views/git/switchBranch";
import { useCommitBox } from "@/components/views/git/useCommitBox";
import { useIntegrateConflicts } from "@/components/views/git/useIntegrateConflicts";
import { useBranchPullRequestBase } from "@/hooks/useBranchComparisonBase";
import { useBranchPullRequestRequest } from "@/hooks/useBranchPullRequestRequest";
import type { GitIdentityProfile } from "@/lib/api/types";
import { BoundGitNetworkOperationError } from "@/lib/boundGitNetworkOperation";
import type { GitRemote } from "@/lib/gitApi";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { applyIdentityToRepository } from "@/lib/source-control/applyIdentity";
import { identityDisplayName } from "@/lib/source-control/identity";
import { useConnectedAccountIds } from "@/stores/useSourceControlAuthStore";
import { getMutationBlockingReasons } from "@/sync/session-worktree-contract";

import type { GitViewModelOptions } from "../useGitViewModel";
import { matchGitmojiFromSubject } from "./gitmojiMatch";
import type { GitViewChanges } from "./useGitViewChanges";
import type { GitViewContext } from "./useGitViewContext";

export function useGitViewBranches(context: GitViewContext, changes: GitViewChanges, { isActive }: { isActive: GitViewModelOptions["isActive"] }) {
  const {
    gitDirectory, t, git, refreshRemotes, settingsGitmojiEnabled, gitmojiEmojis, logMaxCountLocal, operationRecovery, publishChooser,
    commitCelebration, setSyncActionIn, status, worktreeAttachment, fetchBranches, beginIdentityApply, bindingRemoteName,
    sourceControl, endIdentityApply, branches, remotes, binding, worktreeMetadata, rootBranchHint, profiles, globalIdentity,
    currentIdentity, isLoading, syncAction, isGitRepo, log,
  } = context;
  const {
    setRemovingRemoteName, refreshStatusAndBranches, stagedChangeEntries, describeResult, setIntegrateRefreshKey,
    scrollActionPanelToBottom, refreshLog, setPendingDirtySwitchBranch, refreshIdentity, repoRootForIntegrate,
    sourceBranchForIntegrate, shouldShowIntegrateCommits, setHistoryBranchDivider,
  } = changes;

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

  const performCheckout = async (branch: string, isCurrentVisit = () => true) => {
    if (!gitDirectory) return;
    await checkoutAndReport(gitDirectory, branch, {
      git,
      toast,
      t,
      isCurrentVisit,
      refresh: async (checkedOut) => {
        if (!checkedOut) {
          void fetchBranches(gitDirectory, git);
          return;
        }
        await refreshStatusAndBranches(true, isCurrentVisit);
        if (isCurrentVisit()) await refreshLog();
      },
    });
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

  return {
    clearGeneratedHighlights, setCommitMessage, handleRemoveRemote, handleCheckoutBranch, handleCreateBranch, handleRenameBranch,
    handleApplyIdentity, performCheckout, subjectWithGitmoji, stagedCount, commitMessage, generatedHighlights,
    handleGenerateCommitMessage, isGeneratingMessage, handleCommit, commitAction, localBranches, remoteBranches, activeIdentityProfile,
    availableIdentities, canShowBranchWorkflows, integrateCommitsProps, integrateConflicts, branchIntegrationRemoteBranches,
    updateTargetBranch, isBusy, defaultTargetBranch,
  };
}

export type GitViewBranches = ReturnType<typeof useGitViewBranches>;

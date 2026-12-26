import { computed, signal, View } from "nsh";
import type { ComponentProps } from "react";

import type { BranchIntegrationSection as ReactBranchIntegrationSection } from "@/components/views/git/BranchIntegrationSection";
import type { ConflictDialog as ReactConflictDialog } from "@/components/views/git/ConflictDialog";
import type { useCommitCelebration as useReactCommitCelebration } from "@/components/views/git/useCommitCelebration";
import { useLinesOwed } from "@/components/views/git/useLinesOwed";
import { useKeybinds } from "@/hooks/useKeybind";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { useWorkingReviewedFiles } from "@/components/views/git/useWorkingReviewedFiles";
import { entryOf } from "@/components/views/git/workingChangeGroups";
import { workingEntryKey } from "@/components/views/git/workingEntry";
import { getConflictDetails, getGitUnpushedBranchCounts } from "@/lib/gitApi";
import { getRecentBranches, rememberRecentBranch } from "@/components/views/git/recentBranches";
import { findFileRepository } from "@/lib/nestedRepositories";
import { findRepoFile, toAbsoluteFilePath } from "@/lib/path-utils";
import { loadMagicPrompts } from "@/lib/magicPrompts";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { sessionEvents } from "@/lib/sessionEvents";
import type { ContextPanelTab } from "@/stores/ui/types";
import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import type { PendingDiffScope } from "@/stores/useUIStore";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { useCommitCelebration } from "../../ported/components/views/git/useCommitCelebration";
import { useGitViewModel } from "../../ported/components/views/useGitViewModel";
import { useHook } from "../../state/hooks/use-hook";
import { useConfirmDialog } from "../../ui/confirm-dialog";
import type { ConflictDialogProps } from "../../ui/conflict-dialog";
import { GitView } from "../../ui/git-view";
import type { GitViewState } from "../../ui/git-view";
import type { MultiFileDiffEntryProps } from "../../ui/multi-file-diff-entry";
import type { StashesDialogProps } from "../../ui/stashes-dialog";
import type { UnifiedReviewScopeViewProps } from "../../ui/unified-review-scope-view";
import type { UnifiedWorkingChangesBodyProps, WorkingFileStepping } from "../../ui/unified-working-changes-body";
import { useWorkingHeaderControls } from "../../ui/use-working-header-controls";
import { PageRoot } from "../../web/page/page-root";
import { hunkApplier, storeDiffReader, pathUnavailableReason } from "./diff-reads";
import { useReviewScope } from "./review-scope";
import { useWorkingGitFind } from "./working-find";

export type GitScreenProps = {
  directory: () => string | null | undefined;
  isActive?: () => boolean;
  tab?: () => ContextPanelTab;
  onDiffScopeChange?: (scope: PendingDiffScope) => void;
  testID?: string;
};

type ReadyView = Extract<GitViewState, { kind: "ready" }>;
type WorkingScope = Extract<ReadyView["scope"], { kind: "working" }>;

const noop = () => undefined;

export function GitScreen(props: GitScreenProps) {
  const directory = () => props.directory()?.trim() || null;
  const isActive = () => props.isActive?.() ?? true;
  const diffScope = () => {
    const tab = props.tab?.();
    return tab?.diffScope ?? (tab?.stagedDiff ? "staged" : null);
  };
  const fireworks = useCommitCelebration();
  const celebration: ReturnType<typeof useReactCommitCelebration> = {
    committed: (summary, { pushAfter, named }) => fireworks.committed(summary, { pushAfter, named }),
    pushed: ({ deletion, named }) => fireworks.pushed({ deletion, named }),
  };
  const confirmation = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, props.testID ? `${props.testID}-confirm` : undefined);
  const model = useHook(() => useGitViewModel({
    isActive: isActive(),
    directory: directory(),
    diffScope: diffScope(),
    onDiffScopeChange: props.onDiffScopeChange,
    targetFilePath: props.tab?.().targetPath ?? null,
    celebration,
    onGenerated: noop,
    confirm: confirmation.confirm,
  }));

  const scopeShort = signal(false);
  const headerControls = useWorkingHeaderControls({
    get hideScopeCount() { return scopeShort(); },
    get workingCount() { return model().totalWorkingFileCount; },
    get stagedCount() { return model().stagedCount; },
    get turnCount() { return model().lastTurnCount; },
    get showBranchOption() { return Boolean(model().branches?.all?.length); },
    get changeRequestTerm() { return model().prChangeRequestTerm; },
    onScopeChange: (scope) => model().handleScopeChange(scope),
    get unreviewedOnly() { return model().changeGroups.length > 0 ? model().unreviewedOnly : undefined; },
    onChangeUnreviewedOnly: (enabled) => model().setUnreviewedOnly(enabled),
    get showAllRepositories() { return model().showAllRepositories; },
    onChangeShowAllRepositories: (enabled) => model().setShowAllRepositories(enabled),
    get diffWrapLines() { return model().diffWrapLines; },
    onToggleWrapLines: () => model().setDiffWrapLines(!model().diffWrapLines),
    get diffHideWhitespace() { return model().diffHideWhitespace; },
    onToggleHideWhitespace: () => model().setDiffHideWhitespace(!model().diffHideWhitespace),
    get layoutForAllFiles() { return model().effectiveDiffLayout; },
    onLayoutChange: (mode) => model().handleHeaderLayoutChange(mode),
    get showExpandCollapseAll() { return model().changeGroups.length > 0 && !model().isWide; },
    get anyExpanded() { return model().expandedWorkingKeys.size > 0; },
    onToggleExpandCollapseAll: () => model().handleToggleExpandAllWorking(),
  });

  const review = useReviewScope(model, isActive);
  const workingFind = useHook(() => useWorkingGitFind(model(), isActive() && model().activeScope === "working"));
  const findID = props.testID ? `${props.testID}-find` : undefined;
  const reviewed = useHook(() => {
    const groups = model().changeGroups;
    const files = useWorkingReviewedFiles({
      runtimeKey: getRuntimeKey(),
      groups,
      onReviewedChange: (entry, isReviewed) => {
        if (isReviewed) model().handleToggleWorkingEntryExpanded(workingEntryKey(entry), false);
      },
    });
    return { ...files, linesOwed: useLinesOwed(groups) };
  });

  let stepping: WorkingFileStepping | null = null;
  useHook(() => useKeybinds({
    diff_next_file: () => stepping ? stepping.next() : false,
    diff_previous_file: () => stepping ? stepping.previous() : false,
    diff_review_next_file: () => stepping ? stepping.reviewNext() : false,
  }));
  const bindFileStepping = (handlers: WorkingFileStepping) => {
    stepping = handlers;
    return () => {
      if (stepping === handlers) stepping = null;
    };
  };

  const reviewWithStepping = () => {
    const view = review();
    const propsWithFind: UnifiedReviewScopeViewProps = {
      ...view, bindFileStepping, testID: props.testID ? `${props.testID}-review` : undefined,
      find: view.find ? { ...view.find, testID: findID } : undefined,
    };
    return propsWithFind;
  };

  const nestedGit = computed(() => model().git);
  const readLocalDiff = storeDiffReader(() => model().git ?? null);
  const applyHunk = hunkApplier(() => model().git ?? null, getRuntimeKey, async (target, path) => {
    sessionEvents.requestGitRefresh({ directory: target, paths: [path] });
    await useGitStore.getState().fetchStatus(target, model().git);
  });
  const nestedRepository: MultiFileDiffEntryProps["nestedRepository"] = {
    get git() { return nestedGit(); },
    runtimeKey: getRuntimeKey,
    unavailableReason: pathUnavailableReason,
    addProject: (path) => useProjectsStore.getState().addProject(path),
    openNewSessionDraft: (options) => useSessionUIStore.getState().openNewSessionDraft(options),
  };
  const entryActions: NonNullable<UnifiedWorkingChangesBodyProps["entryActions"]> = (entry) => ({
    ...workingFind().entryActions(entry), readLocalDiff, applyHunk, nestedRepository,
  });
  const setPendingInputText = useInputStore.getState().setPendingInputText;
  const setPendingSyntheticParts = useInputStore.getState().setPendingSyntheticParts;

  type FocusRequest = NonNullable<UnifiedWorkingChangesBodyProps["focusRequest"]>;
  const runtimeAPIs = useHook(useRuntimeAPIs);
  const readFocus = signal<FocusRequest | null>(null);
  const readFocusRepository = async (directory: string) => {
    const current = model();
    const request = current.focusRequest;
    if (!request) return;
    if (directory !== current.gitDirectory) current.activateRepository(directory);
    await useGitStore.getState().fetchStatus(directory, runtimeAPIs().git).catch(() => false);
    if (model().focusRequest === request) readFocus.set(request);
  };

  const focusResult = computed<UnifiedWorkingChangesBodyProps["focusResult"]>(() => {
    const current = model();
    const request = current.focusRequest;
    const root = current.currentDirectory;
    if (!request || !root) return undefined;
    const absolute = toAbsoluteFilePath(root, request.path);
    const repository = findFileRepository(absolute, current.allRepositoryDirectories);
    const groups = current.changeGroups.filter((group) => !repository || group.repository === repository)
      .sort((first, second) => Number((second.section === "staged") === request.staged)
        - Number((first.section === "staged") === request.staged));
    for (const group of groups) {
      const path = findRepoFile(repository ? absolute : request.path, group.repository, group.entries.map((entry) => entry.path));
      if (path) return { kind: "found", nonce: request.nonce, entry: entryOf(group, path) };
    }
    const directory = repository ?? current.gitDirectory;
    if (!directory) return undefined;
    if (readFocus() === request) return { kind: "expired", nonce: request.nonce };
    return { kind: "read", nonce: request.nonce, directory };
  });

  const view = computed<GitViewState>(() => {
    const m = model();
    if (m.draftSpace?.kind === "preparing") return { kind: "preparing-space" };
    if (!m.currentDirectory) return { kind: "no-directory" };
    if (m.shouldHideGitState) {
      return m.postBootstrapRefreshFailed ? { kind: "worktree-error", onRetry: m.retryPostBootstrap } : { kind: "worktree-loading" };
    }
    if (m.unreadable) {
      const unreadable: Extract<GitViewState, { kind: "unreadable" }>["props"] & { recheckRepository: (directory: string) => Promise<boolean> } = {
        directory: m.unreadable.directory,
        message: m.unreadable.message,
        recheckRepository: async (target) => {
          await useGitStore.getState().recheckRepository(target, m.git);
          return !useGitStore.getState().directories.get(target)?.repoUnreadable;
        },
      };
      return { kind: "unreadable", props: unreadable };
    }
    if (m.isGitRepo === null || (m.isGitRepo === true && !m.status)) return { kind: "checking" };
    if (m.isGitRepo === false || !m.status) {
      if (m.picksByHand && m.repositoryListing) return { kind: "repository-picker", props: { listing: m.repositoryListing } };
      const root = m.currentDirectory;
      return {
        kind: "nested",
        props: {
          root,
          rootIsGitRepo: m.rootIsGitRepo,
          resolvedIsGitRepo: m.isGitRepo,
          nestedRepos: m.nestedRepos,
          onRetryDiscovery: () => void m.ensureNestedRepos(root, { force: true }),
        },
        worktreeFeaturesUnavailable: m.repairActions.includes("open-without-worktree-features"),
      };
    }
    const status = m.status;
    const gitDirectory = m.gitDirectory;
    const find = workingFind();

    const workingChanges: NonNullable<WorkingScope["workingChanges"]> | undefined =
      (m.repositoryListing || m.hasWorkingChanges || Boolean(m.focusRequest)) && gitDirectory ? {
        unreviewedOnly: m.unreviewedOnly,
        onChangeUnreviewedOnly: m.setUnreviewedOnly,
        scopeDirectory: m.repositoryListing ? m.currentDirectory : gitDirectory,
        projectRoot: m.currentDirectory,
        isWide: m.isWide,
        groups: m.changeGroups,
        repositories: m.repositoryListing,
        knownRepositories: m.allRepositoryDirectories,
        activeRepository: gitDirectory,
        diffStatsOf: m.workingDiffStatsOf,
        hasPendingIndexMutation: m.hasPendingIndexMutation,
        onRevertAll: m.handleRevertAll,
        onRevertDirectory: m.handleRevertDirectory,
        getLayoutForFile: m.getWorkingLayoutForFile,
        diffWrapLines: m.diffWrapLines,
        diffHideWhitespace: m.diffHideWhitespace,
        contentRevisionOf: m.contentRevisionOf,
        focusRequest: m.focusRequest,
        focusResult: focusResult(),
        onFocusRequestExpired: m.dropFocusRequest,
        onWantRepository: (directory) => void readFocusRepository(directory),
        expandedKeys: m.expandedWorkingKeys,
        onToggleExpandedKey: m.handleToggleWorkingEntryExpanded,
        selectedEntry: m.selectedWorkingEntry,
        onSelectEntry: m.selectWorkingEntry,
        onRevealEntry: m.revealWorkingEntry,
        openingEditor: m.openingEditor ? { repository: m.openingEditor.directory, path: m.openingEditor.path } : null,
        onOpenInEditor: m.handleOpenWorkingFileInEditor,
        isReviewed: reviewed().isReviewed,
        onToggleReviewed: reviewed().toggleReviewed,
        linesOwed: reviewed().linesOwed,
        entryActions,
        bindFileStepping,
        testID: props.testID ? `${props.testID}-working` : undefined,
        find: find.bar ? { ...find.bar, testID: findID } : undefined,
        findRequest: find.revealRequest,
      } : undefined;

    const integration: ComponentProps<typeof ReactBranchIntegrationSection> | undefined = m.canShowBranchWorkflows ? {
      currentBranch: status.current,
      localBranches: m.localBranches,
      remoteBranches: m.branchIntegrationRemoteBranches,
      defaultTargetBranch: m.updateTargetBranch,
      onMerge: m.handleMerge,
      onRebase: m.handleRebase,
      disabled: m.isBusy || m.operationRecovery.blocked,
      isOperating: m.branchOperation !== null,
      operationLogs: m.operationLogs,
      onOperationComplete: m.handleOperationComplete,
    } : undefined;

    const stashes: NonNullable<ReadyView["stashes"]> & Pick<StashesDialogProps, "git"> = {
      open: m.isStashesDialogOpen,
      onOpenChange: m.setIsStashesDialogOpen,
      directory: gitDirectory,
      hasUncommittedChanges: (status.files?.length ?? 0) > 0,
      hasStagedChanges: m.stagedChangeEntries.length > 0,
      uncommittedFileCount: status.files?.length ?? 0,
      onChanged: m.onStashesChanged,
      git: m.git,
    };

    const conflict: (ComponentProps<typeof ReactConflictDialog> & Partial<ConflictDialogProps>) | undefined = gitDirectory ? {
      open: m.conflictDialogOpen,
      onOpenChange: m.setConflictDialogOpen,
      conflictFiles: m.conflict.files,
      directory: m.conflict.directory || gitDirectory,
      operation: m.conflict.operation,
      onAbort: m.handleAbortConflict,
      onClearState: m.clearConflictState,
      getConflictDetails: (target) => getConflictDetails(target),
      loadMagicPrompts,
      setPendingInputText,
      setPendingSyntheticParts,
    } : undefined;

    const scope: ReadyView["scope"] = m.activeScope === "working" ? {
      kind: "working",
      header: {
        directory: gitDirectory ?? "",
        status,
        localBranches: m.localBranches,
        remoteBranches: m.remoteBranches,
        branchInfo: m.branches?.branches,
        syncAction: m.operationRecovery.entry?.executing ? m.syncAction : null,
        operationBlocked: m.operationRecovery.blocked,
        remotes: m.headerRemotes,
        sourceControlIdentities: m.sourceControlIdentities,
        sourceControlProviders: m.sourceControlProviders,
        onFetch: m.headerActions.onFetch,
        onPull: m.headerActions.onPull,
        onSync: m.headerActions.onSync,
        onPublish: m.headerActions.onPublish,
        onChooseSyncTargets: m.headerActions.onChooseSyncTargets,
        onRemoveRemote: m.headerActions.onRemoveRemote,
        removingRemoteName: m.removingRemoteName,
        branchMemory: { getRecentBranches, rememberRecentBranch, getGitUnpushedBranchCounts },
        onCheckoutBranch: m.headerActions.onCheckoutBranch,
        onCreateBranch: m.headerActions.onCreateBranch,
        onRenameBranch: m.headerActions.onRenameBranch,
        activeIdentityProfile: m.activeIdentityProfile,
        availableIdentities: m.availableIdentities,
        onSelectIdentity: m.headerActions.onSelectIdentity,
        isApplyingIdentity: m.isSettingIdentity,
        identityAttention: m.identityAttention,
        identityApplicability: m.identityApplicabilityOf,
        onConfigureRepository: m.runtime.isVSCode ? undefined : m.headerActions.onConfigureRepository,
        onIdentityMenuOpen: m.headerActions.onIdentityMenuOpen,
        isWorktreeMode: Boolean(m.worktreeMetadata),
        onOpenStashes: m.openStashes,
        onOpenUpdateBranch: m.canShowBranchWorkflows ? m.headerActions.onOpenUpdateBranch : undefined,
        onOpenReintegrateCommits: m.integrateCommitsProps || m.integrateConflicts.conflicts.length > 0 ? m.headerActions.onOpenReintegrateCommits : undefined,
        scopeControl: headerControls.scopeControl,
        scopeText: String(m.totalWorkingFileCount),
        onScopeShortChange: scopeShort.set,
        trailingControls: headerControls.trailingControls,
        onStartReview: m.showWorkingReviewAction ? m.headerActions.onStartReview : undefined,
        reviewSubmitting: m.reviewFlowSubmitting,
        onOpenWalkthrough: m.showWorkingWalkthroughAction ? m.headerActions.onOpenWalkthrough : undefined,
        pullRequest: m.prChipStatus?.changeRequest ?? m.prChipStatus?.pr ?? null,
        pullRequestProvider: m.prChipStatus?.changeRequest?.provider ?? null,
        prChecks: m.prChipStatus?.ci?.summary ?? m.prChipStatus?.checks ?? null,
        pullRequestStack: m.prChipStatus?.stack ?? null,
        onOpenPullRequest: gitDirectory ? m.headerActions.onOpenPullRequest : undefined,
        repositoryName: m.headerRepositoryName,
        repositoryOptions: m.pickerRepositories,
        repositoryRoot: m.currentDirectory,
        onSelectRepository: m.headerActions.onSelectRepository,
      },
      operationStatus: {
        entry: m.operationRecovery.entry,
        onRefresh: () => void m.operationRecovery.refresh(() => m.refreshAfterGitAction(undefined, { force: true })),
        onCancel: () => void m.operationRecovery.cancel(),
      },
      inProgressOperation: status.mergeInProgress?.head || status.rebaseInProgress?.headName || status.rebaseInProgress?.onto ? {
        mergeInProgress: status.mergeInProgress,
        rebaseInProgress: status.rebaseInProgress,
        onContinue: m.handleContinueOperation,
        onAbort: m.handleAbortOperation,
        onResolveWithAI: m.handleResolveWithAIFromBanner,
        conflictCount: m.conflictCount,
        isLoading: m.isLoading,
      } : undefined,
      workingChanges,
      commit: {
        stagedCount: m.stagedCount,
        commitMessage: m.commitMessage,
        onCommitMessageChange: m.setCommitMessage,
        generatedHighlights: m.generatedHighlights,
        onInsertHighlights: m.handleInsertHighlights,
        onGenerateMessage: m.handleGenerateCommitMessage,
        isGeneratingMessage: m.isGeneratingMessage,
        onCommit: () => m.handleCommit({ pushAfter: false }),
        onCommitAndPush: () => m.handleCommit({ pushAfter: true }),
        commitAction: m.commitAction,
        networkOperationBlocked: m.operationRecovery.blocked,
        hasPendingIndexMutation: m.hasPendingIndexMutation,
        gitmojiEnabled: m.settingsGitmojiEnabled,
        onOpenGitmojiPicker: () => m.setIsGitmojiPickerOpen(true),
        collapsible: true,
        repositoryName: m.activeRepositoryName,
      },
      onOpenStashes: () => m.setIsStashesDialogOpen(true),
    } : { kind: "review", props: reviewWithStepping() };

    return {
      kind: "ready",
      scope,
      repositoryConfiguration: m.runtime.isVSCode ? undefined : {
        open: m.isRepositoryConfigurationOpen,
        onOpenChange: m.setRepositoryConfigurationOpen,
        directory: isActive() ? gitDirectory ?? "" : "",
      },
      reviewFlow: {
        open: m.reviewDialogOpen,
        onOpenChange: m.setReviewDialogOpen,
        projectDirectory: gitDirectory ?? m.currentDirectory ?? null,
        submitting: m.reviewFlowSubmitting,
        onConfirm: m.handleStartReviewFlow,
      },
      updateBranch: {
        open: m.isUpdateBranchDialogOpen,
        currentBranch: status.current ?? "",
        operating: m.branchOperation !== null,
        onOpenChange: m.setIsUpdateBranchDialogOpen,
        integration,
      },
      integrateCommits: gitDirectory ? {
        open: m.isIntegrateCommitsDialogOpen,
        onOpenChange: m.setIsIntegrateCommitsDialogOpen,
        directory: gitDirectory,
        source: m.integrateCommitsProps,
        conflicts: m.integrateConflicts.conflicts,
        onReloadConflicts: m.integrateConflicts.reload,
        localBranches: m.localBranches,
        defaultTargetBranch: m.defaultTargetBranch,
        refreshKey: m.integrateRefreshKey,
        onRefresh: m.refreshIntegrateCommits,
      } : undefined,
      stashes,
      gitmojiPicker: {
        open: m.isGitmojiPickerOpen,
        onOpenChange: m.setIsGitmojiPickerOpen,
        entries: m.gitmojiEmojis,
        onSelect: m.handleSelectGitmoji,
      },
      publish: m.publishChooser.context ? { context: m.publishChooser.context, onSelect: m.publishChooser.settle } : undefined,
      publishConfirmation: confirmation.dialog,
      contributorDestination: { candidates: m.contributorDestination.candidates, onSelect: m.contributorDestination.settle },
      conflict,
      dirtyBranchSwitch: {
        open: m.pendingDirtySwitchBranch !== null,
        onOpenChange: (open) => { if (!open) m.setPendingDirtySwitchBranch(null); },
        targetBranch: m.pendingDirtySwitchBranch ?? "",
        changedFileCount: status.files?.length ?? 0,
        onCommitAndSwitch: m.dirtySwitch.onCommitAndSwitch,
        onGenerateMessage: m.dirtySwitch.onGenerateMessage,
        onRevertAndSwitch: m.dirtySwitch.onRevertAndSwitch,
      },
      stashRetry: {
        open: m.stashDialogOpen,
        onOpenChange: m.setStashDialogOpen,
        operation: m.stashRetry.operation,
        targetBranch: m.stashRetry.label || m.stashRetry.branch,
        onConfirm: m.handleStashAndRetry,
      },
    };
  });

  return (
    <View class="flex-1 bg-background" testID={props.testID}>
      <PageRoot surface="git">{() => (
        <GitView
          isActive={isActive()}
          view={view()}
          onLayout={(event) => model().onLayout(event)}
          testID={props.testID ? `${props.testID}-view` : undefined}
        />
      )}</PageRoot>
    </View>
  );
}


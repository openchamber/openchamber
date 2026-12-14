import { signal } from "nsh";

import type { useCommitCelebration as ReactCommitCelebration } from "@/components/views/git/useCommitCelebration";
import { hasUncommittedTrackedChanges } from "@/components/views/git/changeStatus";
import { useRepositoryChangeGroups } from "@/components/views/git/useRepositoryChangeGroups";
import { useIsContributorWorktree } from "@/hooks/useIsContributorWorktree";
import { useProjectRepositories } from "@/hooks/useProjectRepositories";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { getConflictDetails, stageGitFile, stageGitFiles, unstageGitFile, unstageGitFiles } from "@/lib/gitApi";
import { loadMagicPrompts } from "@/lib/magicPrompts";
import { useGitLoadingStatus, useGitStatus, useIsGitRepo, useStaleClearedSelections } from "@/stores/useGitStore";
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch";
import { workingEntryKey } from "@/components/views/git/workingEntry";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { useCommitCelebration } from "../../ported/components/views/git/useCommitCelebration";
import { useGitViewModel } from "../../ported/components/views/useGitViewModel";
import { useHook } from "../../state/hooks/use-hook";
import { useConfirmDialog } from "../../ui/confirm-dialog";
import { MobileChangesSurface } from "../../ui/mobile-changes-surface";
import type { MobileChangesModel, MobileChangesSurfaceProps } from "../../ui/mobile-changes-surface";
import { useMobileWorkingChanges } from "../../ui/use-mobile-working-changes";
import type { MobileGitOperations } from "../../ui/use-mobile-working-changes";
import { pathUnavailableReason } from "../git/diff-reads";

type Working = NonNullable<MobileChangesModel["working"]>;
type OpenDiff = Parameters<NonNullable<Working["onOpenDiffChange"]>>[0];
type Detail = ReturnType<NonNullable<Working["detail"]>>;

export function MobileWorkspaceGit(props: MobileChangesSurfaceProps & { sessionId: string | null }) {
  const root = () => props.rootDirectory ?? "";
  const repo = useHook(() => useProjectRepositories(root() || null, { visible: props.visible === true }));
  const directory = () => repo().gitDirectory ?? root();
  const choosesPushDestination = useHook(() => useIsContributorWorktree(directory()));
  const fireworks = useCommitCelebration();
  const celebration: ReturnType<typeof ReactCommitCelebration> = {
    committed: (summary, { pushAfter, named }) => fireworks.committed(summary, { pushAfter, named }),
    pushed: ({ deletion, named }) => fireworks.pushed({ deletion, named }),
  };
  const confirmation = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") });
  // The phone surface renders React's commit bar from this model, as GitScreen's panel does; the
  // list itself keeps the phone's own rows and staging model below.
  const panel = useHook(() => useGitViewModel({
    isActive: props.visible === true,
    directory: directory() || null,
    celebration,
    onGenerated: () => {},
    confirm: confirmation.confirm,
  }));
  const git = useHook(() => useRuntimeAPIs().git);
  const status = useHook(() => useGitStatus(directory() || null));
  const isGitRepo = useHook(() => useIsGitRepo(directory() || null));
  const loadingStatus = useHook(() => useGitLoadingStatus(directory() || null));
  const staleCleared = useHook(() => useStaleClearedSelections(root() || null));
  const detail = signal<{ key: string; result: Detail } | null>(null);
  let openDiff: OpenDiff | undefined;
  const requestDiff: OpenDiff = (directory, path, staged) => {
    detail.set(null);
    openDiff?.(directory, path, staged);
  };
  const activate = (path: string) => repo().activate(path);
  const operations: MobileGitOperations = {
    stageGitFile, stageGitFiles, unstageGitFile, unstageGitFiles,
    revertGitFile: (path, file, options) => git().revertGitFile(path, file, options),
    refresh: async (path) => repo().refresh(path),
  };
  const working = useHook(() => useMobileWorkingChanges({
    repository: repo(), rootDirectory: root(), activeDirectory: directory(),
    activeStatus: status(), onOpenDiff: requestDiff, onActivate: activate,
    git: operations, useRepositoryChangeGroups, staleCleared: staleCleared(),
  }));
  const filesIn: Working["filesIn"] = (path) => repo().repositories.find((item) => item.directory === path)?.files ?? [];
  const setPendingInputText = useInputStore.getState().setPendingInputText;
  const setPendingSyntheticParts = useInputStore.getState().setPendingSyntheticParts;
  const model: MobileChangesModel = {
    get runtimeKey() { return getRuntimeKey(); },
    get sessionId() { return props.sessionId; },
    get isGitRepo() { return isGitRepo(); },
    get loadingStatus() { return loadingStatus(); },
    get status() { return status(); },
    get branch() {
      const m = panel();
      const current = status();
      const dir = directory() || "";
      return {
        currentBranch: current?.current,
        localBranches: m.localBranches,
        remoteBranches: m.remoteBranches,
        branchInfo: m.branches?.branches,
        currentBranchAhead: current?.ahead,
        onCheckout: m.headerActions.onCheckoutBranch,
        onCreate: m.headerActions.onCreateBranch,
        disabled: loadingStatus(),
        directory: dir,
        switchBlockedNotice: (current?.files?.length ?? 0) > 0 ? t("gitView.branch.switchBlockedNotice") : null,
      };
    },
    get identity() {
      const m = panel();
      return {
        activeProfile: m.activeIdentityProfile,
        quiet: true,
        iconOnly: true,
        identities: m.availableIdentities,
        attention: m.identityAttention,
        triggerClassName: "max-w-[10rem] shrink [&_.git-identity-label]:hidden sm:[&_.git-identity-label]:inline",
        onOpen: m.headerActions.onIdentityMenuOpen,
        onSelect: m.headerActions.onSelectIdentity,
        isApplying: m.isSettingIdentity,
        onConfigure: () => m.setRepositoryConfigurationOpen(true),
        applicability: m.identityApplicabilityOf,
        sourceControlProviders: m.sourceControlProviders,
      };
    },
    get sync() {
      const m = panel();
      const current = status();
      return {
        syncAction: m.operationRecovery.entry?.executing ? m.syncAction : null,
        remotes: m.headerRemotes,
        onFetch: m.headerActions.onFetch,
        onPull: m.headerActions.onPull,
        onSync: m.headerActions.onSync,
        onPublish: m.headerActions.onPublish,
        onChooseSyncTargets: m.headerActions.onChooseSyncTargets,
        currentBranch: current?.current,
        hasTracking: Boolean(current?.tracking),
        disabled: loadingStatus() || m.operationRecovery.blocked,
        aheadCount: current?.ahead ?? 0,
        behindCount: current?.behind ?? 0,
        trackingRemoteName: current?.tracking?.split("/")[0],
        trackingBranch: current?.tracking,
        hasUncommittedChanges: hasUncommittedTrackedChanges(current?.files ?? []),
        choosesPushDestination: choosesPushDestination(),
      };
    },
    get walkthroughTarget(): MobileChangesModel["walkthroughTarget"] {
      return status()?.files?.length ? { source: { kind: "working-tree", scope: "all" } } : null;
    },
    get reviewFlow() {
      const m = panel();
      return { submitting: m.reviewFlowSubmitting, onConfirm: m.handleStartReviewFlow };
    },
    get operation() {
      const m = panel();
      return {
        entry: m.operationRecovery.entry,
        onRefresh: () => void m.operationRecovery.refresh(() => m.refreshAfterGitAction(undefined, { force: true })),
        onCancel: () => void m.operationRecovery.cancel(),
      };
    },
    get banner() {
      const current = status();
      const m = panel();
      if (!(current?.mergeInProgress?.head || current?.rebaseInProgress?.headName || current?.rebaseInProgress?.onto)) return undefined;
      return {
        mergeInProgress: current.mergeInProgress,
        rebaseInProgress: current.rebaseInProgress,
        onContinue: m.handleContinueOperation,
        onAbort: m.handleAbortOperation,
        onResolveWithAI: m.handleResolveWithAIFromBanner,
        conflictCount: m.conflictCount,
        isLoading: m.isLoading,
      };
    },
    get publish() {
      const chooser = panel().publishChooser;
      return chooser.context ? { context: chooser.context, onSelect: chooser.settle } : undefined;
    },
    get publishConfirmation() { return confirmation.dialog; },
    get contributor() {
      const chooser = panel().contributorDestination;
      return { candidates: chooser.candidates, onSelect: chooser.settle };
    },
    get conflict() {
      const m = panel();
      const dir = m.gitDirectory;
      return dir ? {
        open: m.conflictDialogOpen,
        onOpenChange: m.setConflictDialogOpen,
        conflictFiles: m.conflict.files,
        directory: m.conflict.directory || dir,
        operation: m.conflict.operation,
        onAbort: m.handleAbortConflict,
        onClearState: m.clearConflictState,
        getConflictDetails: (target: string) => getConflictDetails(target),
        loadMagicPrompts,
        setPendingInputText,
        setPendingSyntheticParts,
      } : undefined;
    },
    get dirtySwitch() {
      const m = panel();
      const current = status();
      return {
        open: m.pendingDirtySwitchBranch !== null,
        onOpenChange: (open: boolean) => { if (!open) m.setPendingDirtySwitchBranch(null); },
        targetBranch: m.pendingDirtySwitchBranch ?? "",
        changedFileCount: current?.files?.length ?? 0,
        onCommitAndSwitch: m.dirtySwitch.onCommitAndSwitch,
        onGenerateMessage: m.dirtySwitch.onGenerateMessage,
        onRevertAndSwitch: m.dirtySwitch.onRevertAndSwitch,
      };
    },
    onActivate: activate,
    onRetryDiscovery: () => repo().retryDiscovery(),
    working: {
      get headerName() { return working().headerName; },
      get groups() { return working().groups; },
      get hasRepositoryRows() { return working().lists; },
      rowsFor: (groups, note) => working().rowsFor(
        working().groups.filter((group) => groups.some((visibleGroup) => visibleGroup.id === group.id)),
        note,
      ) ?? {},
      get panel() {
        return {
          diffStats: status()?.diffStats,
          revertingPaths: new Set<string>(),
          isRevertingAll: working().isRevertingAll,
          revertIn: working().revertIn,
          onRevertAll: working().revertAll,
        };
      },
      filesIn,
      onOpenDiffChange: (callback) => {
        openDiff = callback;
        return () => { openDiff = undefined; };
      },
      detail: (entry) => {
        const current = detail();
        return current?.key === workingEntryKey(entry) ? current.result : { diff: null };
      },
      // React's MobileChangesSurface reads the file's two versions (getGitFileDiff) and lets the viewer
      // diff them, not git's -U3 patch: the sheet then shows React's context and expands in place.
      readDiff: async (entry, abort) => {
        const key = workingEntryKey(entry);
        const repository = repo().repositories.find((item) => item.directory === entry.repository);
        const file = repository?.files.find((item) => item.path === entry.path);
        if (!file) return;
        const staged = entry.section === "staged";
        const currentRuntime = captureRuntimeInstance();
        const settle = (result: Detail) => {
          if (!abort.aborted && currentRuntime()) detail.set({ key, result });
        };
        detail.set(null);
        const api = git();
        if (!api?.getGitFileDiff) {
          settle({ diff: null, error: "Diff is unavailable on this runtime" });
          return;
        }
        try {
          const response = await api.getGitFileDiff(entry.repository, { path: file.path, staged: staged || undefined, previousPath: file.previousPath });
          settle({ diff: { original: response.original ?? "", modified: response.modified ?? "", isBinary: response.isBinary, submodule: response.submodule } });
        } catch (error) {
          const reason = error instanceof Error ? pathUnavailableReason(error) : undefined;
          if (reason === "path_not_found") void repo().refresh(entry.repository);
          if (reason) settle({ diff: null, unavailableReason: reason === "path_not_found" ? undefined : reason });
          else settle({ diff: null, error: error instanceof Error ? error.message : String(error) });
        }
      },
    },
    get commit() {
      const m = panel();
      return {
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
        isMobile: true,
        repositoryName: m.activeRepositoryName,
      };
    },
  };
  return <MobileChangesSurface
    rootDirectory={root()} repository={repo()} model={model} visible={props.visible}
    closing={props.closing} initialDiff={props.initialDiff} initialCommit={props.initialCommit}
    onNavigatedToChat={props.onNavigatedToChat} spacePreparing={props.spacePreparing} testID={props.testID}
  />;
}

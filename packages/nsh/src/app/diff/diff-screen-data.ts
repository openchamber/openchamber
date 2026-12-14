import React from "react";

import { useReviewFlowStart } from "@/components/session/useReviewFlowStart";
import type { DiffScope, FileEntry } from "@/components/views/diffView/types";
import { useDiffReviewedFiles } from "@/components/views/diffView/useDiffReviewedFiles";
import { useDiffViewComparisons } from "@/components/views/diffView/useDiffViewComparisons";
import { useDiffViewEditor } from "@/components/views/diffView/useDiffViewEditor";
import { useLastTurnDiff } from "@/components/views/useLastTurnDiff";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useNestedGitDirectory } from "@/hooks/useNestedGitDirectory";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { useSelectedTurnDiff } from "@/hooks/useSelectedTurnDiff";
import { isVSCodeRuntime } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { sessionEvents } from "@/lib/sessionEvents";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { useRepositoryBinding } from "@/lib/source-control/repository-binding";
import type { WalkthroughTarget } from "@/lib/walkthrough/types";
import { useGitLoadingStatus, useGitStatus, useGitStore, useIsGitRepo } from "@/stores/useGitStore";
import type { PendingDiffScope } from "@/stores/useUIStore";
import { useUIStore } from "@/stores/useUIStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useDiffViewRefresh } from "../../ported/components/views/diffView/useDiffViewRefresh";
import type { DiffViewContentState } from "../../ui/diff-view";

export type DiffScreenInput = {
  targetDirectory: string | null;
  visible: boolean;
  diffScope: DiffScope | null;
  screenWidth: number;
  onDiffScopeChange: (scope: PendingDiffScope) => void;
};

const NO_PATHS: ReadonlySet<string> = new Set();
const SIDE_BY_SIDE_MIN_WIDTH = 1100;

const toggled = (previous: ReadonlySet<string>, path: string, on: boolean): ReadonlySet<string> => {
  if (previous.has(path) === on) return previous;
  const next = new Set(previous);
  if (on) next.add(path);
  else next.delete(path);
  return next;
};

export function useDiffScreenData(input: DiffScreenInput) {
  const { targetDirectory, visible, diffScope, screenWidth, onDiffScopeChange } = input;
  const { t } = useI18n();
  const { git, files, sourceControl } = useRuntimeAPIs();
  const panelDirectory = useEffectiveDirectory();
  const foreign = Boolean(targetDirectory);
  const rootDirectory = targetDirectory ?? panelDirectory;
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const nested = useNestedGitDirectory(rootDirectory ?? null, { enabled: visible, recheckOnOpen: true });
  const effectiveDirectory = nested.gitDirectory ?? rootDirectory;
  const binding = useRepositoryBinding(effectiveDirectory, sourceControl);
  const openContextPanelTab = useUIStore((state) => state.openContextPanelTab);
  const requestWalkthroughTarget = useWalkthroughStore((state) => state.requestTarget);
  const isMobile = useUIStore((state) => state.isMobile);
  const isGitRepo = useIsGitRepo(effectiveDirectory ?? null);
  const status = useGitStatus(effectiveDirectory ?? null);
  const isLoadingStatus = useGitLoadingStatus(effectiveDirectory ?? null);
  const setActiveDirectory = useGitStore((state) => state.setActiveDirectory);
  const ensureStatus = useGitStore((state) => state.ensureStatus);
  const selectNestedRepo = useGitStore((state) => state.selectNestedRepo);
  const fetchStatus = useGitStore((state) => state.fetchStatus);
  const fetchBranches = useGitStore((state) => state.fetchBranches);
  const clearDiffCache = useGitStore((state) => state.clearDiffCache);
  const setDiff = useGitStore((state) => state.setDiff);
  const pendingTurnDiffFile = useUIStore((state) => state.pendingTurnDiffFile);
  const setPendingTurnDiffFile = useUIStore((state) => state.setPendingTurnDiffFile);
  const diffLayoutPreference = useUIStore((state) => state.diffLayoutPreference);
  const diffFileLayout = useUIStore((state) => state.diffFileLayout);
  const setDiffLayoutForAllFiles = useUIStore((state) => state.setDiffLayoutForAllFiles);
  const diffWrapLines = useUIStore((state) => state.diffWrapLines);
  const setDiffWrapLines = useUIStore((state) => state.setDiffWrapLines);
  const diffHideWhitespace = useUIStore((state) => state.diffHideWhitespace);
  const setDiffHideWhitespace = useUIStore((state) => state.setDiffHideWhitespace);
  const diffFileListMode = useUIStore((state) => state.diffFileListMode);
  const setDiffFileListMode = useUIStore((state) => state.setDiffFileListMode);
  const openContextFileAtLine = useUIStore((state) => state.openContextFileAtLine);
  const panelSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionId = foreign ? null : panelSessionId;

  const [activeDiffScope, setActiveDiffScope] = React.useState<DiffScope>(
    diffScope === null && !isVSCodeRuntime() ? "branch" : diffScope ?? "working",
  );
  React.useEffect(() => {
    if (diffScope !== null) setActiveDiffScope(diffScope);
  }, [diffScope]);
  const [expandedFiles, setExpandedFiles] = React.useState<ReadonlySet<string>>(NO_PATHS);
  const [liveRows, setLiveRows] = React.useState<ReadonlySet<string>>(NO_PATHS);
  const [fileDiffRefreshNonce, setFileDiffRefreshNonce] = React.useState<Map<string, number>>(() => new Map());
  const [workingTreeRevision, setWorkingTreeRevision] = React.useState(0);

  const { turnId, turnSessionId, reset: resetSelectedTurn } = useSelectedTurnDiff({
    visible, isTurnScope: activeDiffScope === "turn", currentSessionId, request: pendingTurnDiffFile,
  });
  const { count: latestTurnFileCount } = useLastTurnDiff(currentSessionId, rootDirectory ?? undefined, {
    enabled: visible && Boolean(turnId), live: true,
  });
  const isMobileLayout = isMobile || screenWidth <= 768;
  const isTreeMode = diffFileListMode === "tree" && !isMobileLayout;
  const comparisons = useDiffViewComparisons({
    currentSessionId: turnSessionId, rootDirectory, visible, activeDiffScope, status, effectiveDirectory, binding,
    setActiveDiffScope, onDiffScopeChange, fetchBranches, git, isGitRepo, diffScope, turnId,
    expandedFiles, liveStackedFiles: isTreeMode ? undefined : liveRows, t,
  });
  const {
    turnDiffLoaded, turnDiffError, retryTurnDiff, lastTurnDiffData, turnFileCount, workingFileCount, stagedFileCount,
    currentBranch, prComparison, pullRequestContext, selectedPr, prChangeRequestTerm, commitComparison, selectedCommitHash,
    qualifiedBranchBase, branchBaseSource, isBranchBaseResolved, showBranchOption, setComparisonRetryRevision,
    commentOrigin, comparison, commitFiles, commitFilesError, branchFiles, branchFilesError, loadFullComparisonDiff,
    comparisonDiffData, branchFileCount, changedFiles,
  } = comparisons;
  const filesReady = activeDiffScope === "turn"
    ? turnDiffLoaded
    : activeDiffScope === "branch" || activeDiffScope === "commit" || activeDiffScope === "pr"
      ? comparison.files !== null
      : status !== null;
  const { reviewedPaths, toggleReviewed } = useDiffReviewedFiles({
    runtimeKey, directory: effectiveDirectory, activeDiffScope, changedFiles, filesReady, qualifiedBranchBase, currentBranch,
    selectedCommitHash, selectedPr, turnSessionId, turnId, comparisonFiles: comparison.files, lastTurnDiffData,
    onReviewedChange: (path, reviewed) => setExpandedFiles((previous) => toggled(previous, path, !reviewed)),
  });

  useDiffViewRefresh({
    visible, effectiveDirectory, setActiveDirectory, ensureStatus, git, runtimeKey,
    captureScrollAnchor: () => null, restoreScrollAnchor: () => {}, clearDiffCache, setFileDiffRefreshNonce,
    setWorkingTreeRevision, fetchStatus, fileDiffRefreshNonce, onGitRefreshHint: sessionEvents.onGitRefreshHint,
  });

  const forcedStaged = activeDiffScope === "staged" ? true : activeDiffScope === "working" ? false : null;
  const { handleHeaderLayoutChange, openingEditorFilePath, handleOpenInEditor, handleRetryComparisonDiff } = useDiffViewEditor({
    setDiffLayoutForAllFiles, rootDirectory, effectiveDirectory, git, activeDiffStaged: forcedStaged ?? false, setDiff, files,
    openContextFileAtLine, setComparisonRetryRevision,
  });
  const { submitting, start: startReviewFlow } = useReviewFlowStart(currentSessionId, rootDirectory, () => {});

  const layoutFor = (file: FileEntry): "inline" | "side-by-side" => {
    const override = diffFileLayout[file.path];
    if (override) return override;
    if (diffLayoutPreference === "inline") return "inline";
    if (diffLayoutPreference === "side-by-side") return "side-by-side";
    return file.isNew || screenWidth < SIDE_BY_SIDE_MIN_WIDTH ? "inline" : "side-by-side";
  };
  const currentLayoutForAllFiles: "inline" | "side-by-side" | null = changedFiles.length === 0
    ? null
    : changedFiles.every((file) => layoutFor(file) === "side-by-side") ? "side-by-side" : "inline";

  const stagedOf = () => forcedStaged ?? false;

  const contentState = ((): DiffViewContentState => {
    if (activeDiffScope !== "turn" && nested.unreadable) return { kind: "git-unreadable", directory: nested.unreadable.directory, message: nested.unreadable.message };
    if (activeDiffScope !== "turn" && isLoadingStatus && !status) return { kind: "loading-repository" };
    if (activeDiffScope !== "turn" && isGitRepo === false) return { kind: "not-git" };
    if (activeDiffScope === "pr") {
      if (prComparison.diffUnavailable) return { kind: "pr-unavailable", unavailable: { provider: prComparison.provider } };
      if (!selectedPr || comparison.error) {
        const label = comparison.error ?? prComparison.error ?? t(prComparison.loading
          ? changeRequestCopy("session.githubPrPicker.loading.pullRequests", prChangeRequestTerm)
          : changeRequestCopy("pullRequestComparison.pickAbove", prChangeRequestTerm));
        const failed = Boolean(comparison.error || prComparison.error);
        return {
          kind: "pr-picker", label, waiting: failed || prComparison.loading,
          retry: failed ? () => void (selectedPr ? comparison.refresh() : prComparison.refresh()) : undefined,
        };
      }
      if (!comparison.files) return { kind: "loading-diff" };
    }
    if (activeDiffScope === "commit") {
      if (commitFilesError) return { kind: "comparison-error", message: commitFilesError, retry: () => void comparison.refresh() };
      if (!selectedCommitHash && !commitComparison.loading) return { kind: "commit-empty", message: commitComparison.error ?? undefined };
      if (!commitFiles) return { kind: "loading-diff" };
    }
    if (activeDiffScope === "branch") {
      const baseInputsLoading = status === null || binding.status === "idle" || binding.status === "loading";
      if (!isBranchBaseResolved || (!qualifiedBranchBase && baseInputsLoading)) return { kind: "resolving-base" };
      if (!qualifiedBranchBase) return { kind: "no-base" };
      if (branchFilesError) return { kind: "branch-error", message: branchFilesError, retry: () => void comparison.refresh() };
      if (branchFiles === null) return { kind: "loading-branch-files" };
    }
    if (activeDiffScope === "turn" && turnDiffError) return { kind: "turn-error", message: turnDiffError, retry: retryTurnDiff };
    if (activeDiffScope === "turn" && (!turnDiffLoaded || pendingTurnDiffFile) && turnSessionId) return { kind: "loading-turn" };
    return { kind: "ready" };
  })();

  const showWalkthroughAction = activeDiffScope !== "turn" && !isMobileLayout && !isVSCodeRuntime();
  const showWalkthroughButton = changedFiles.length > 0 && showWalkthroughAction && (activeDiffScope !== "pr" || Boolean(pullRequestContext));
  const openWalkthrough = () => {
    const directory = effectiveDirectory ?? "";
    const localSource: WalkthroughTarget = {
      source: activeDiffScope === "commit" && selectedCommitHash ? { kind: "commit", hash: selectedCommitHash }
        : activeDiffScope === "branch" && qualifiedBranchBase && currentBranch ? { kind: "branch", baseRef: qualifiedBranchBase, headRef: currentBranch }
        : { kind: "working-tree", scope: activeDiffScope === "staged" || activeDiffScope === "working" ? activeDiffScope : "all" },
    };
    requestWalkthroughTarget(directory, activeDiffScope === "pr" && selectedPr && pullRequestContext
      ? { source: selectedPr, context: pullRequestContext }
      : localSource);
    if (foreign && panelDirectory) openContextPanelTab(panelDirectory, { mode: "walkthrough", targetDirectory: rootDirectory });
    else openContextPanelTab(rootDirectory ?? directory, { mode: "walkthrough", targetDirectory: null });
  };
  const chooseScope = (scope: Exclude<DiffScope, "all">) => {
    resetSelectedTurn();
    setPendingTurnDiffFile(null);
    setActiveDiffScope(scope);
    onDiffScopeChange(scope);
  };

  return {
    foreign, panelDirectory, rootDirectory, effectiveDirectory, nested, binding, runtimeKey, git, isMobile, isMobileLayout, isTreeMode,
    activeDiffScope, chooseScope, comparisons, contentState, changedFiles, reviewedPaths, toggleReviewed,
    expandedFiles,
    onExpand: (path: string, open: boolean) => setExpandedFiles((previous) => toggled(previous, path, open)),
    onExpandAll: (open: boolean) => setExpandedFiles(open ? new Set(changedFiles.map(({ path }) => path)) : NO_PATHS),
    onLiveChange: (path: string, live: boolean) => setLiveRows((previous) => toggled(previous, path, live)),
    layoutFor, currentLayoutForAllFiles, stagedOf, workingTreeRevision, fileDiffRefreshNonce,
    comparisonDiffData, lastTurnDiffData, loadFullComparisonDiff, commentOrigin, handleRetryComparisonDiff,
    openingEditorFilePath, handleOpenInEditor,
    toolbar: {
      diffFileListMode, setDiffFileListMode, diffWrapLines, setDiffWrapLines, diffWrapLinesStore: diffWrapLines,
      diffHideWhitespace, setDiffHideWhitespace, currentLayoutForAllFiles, handleHeaderLayoutChange,
    },
    scopeCounts: {
      historicalTurn: turnId ? { count: turnFileCount } : null,
      workingCount: workingFileCount, stagedCount: stagedFileCount,
      turnCount: turnId ? latestTurnFileCount : turnFileCount, branchCount: branchFileCount,
      commitCount: activeDiffScope === "commit" ? commitFiles?.length ?? null : null,
      prCount: activeDiffScope === "pr" ? comparison.files?.length ?? null : null,
      showBranchOption, changeRequestTerm: prChangeRequestTerm,
    },
    selectNestedRepo: (repository: string) => { if (rootDirectory) selectNestedRepo(rootDirectory, repository); },
    showReviewAction: Boolean(currentSessionId) && activeDiffScope !== "turn" && activeDiffScope !== "commit" && activeDiffScope !== "pr" && !isMobileLayout && !isVSCodeRuntime(),
    reviewFlow: { submitting, onConfirm: startReviewFlow },
    showWalkthroughButton, openWalkthrough,
  };
}

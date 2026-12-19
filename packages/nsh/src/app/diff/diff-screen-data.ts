import React from "react";
import type { ViewRef } from "nsh";

import { useReviewFlowStart } from "@/components/session/useReviewFlowStart";
import { buildDiffTreeRows } from "@/components/views/diffFileTree";
import type { DiffScrollAnchor } from "@/components/views/diffScrollAnchor";
import type { DiffScope } from "@/components/views/diffView/types";
import { useDiffReviewedFiles } from "@/components/views/diffView/useDiffReviewedFiles";
import { useDiffViewComparisons } from "@/components/views/diffView/useDiffViewComparisons";
import { useDiffViewEditor } from "@/components/views/diffView/useDiffViewEditor";
import { useDiffViewNavigation } from "@/components/views/diffView/useDiffViewNavigation";
import { useDiffViewTurnNavigation } from "@/components/views/diffView/useDiffViewTurnNavigation";
import { useLastTurnDiff } from "@/components/views/useLastTurnDiff";
import { useKeybinds } from "@/hooks/useKeybind";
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

import { focusedField } from "../../host/focus";
import { useChangedFileStepping } from "../../ported/components/views/diffView/useChangedFileStepping";
import type { ChangedFileFocus } from "../../ported/components/views/diffView/useChangedFileStepping";
import { useDiffViewFileSelection } from "../../ported/components/views/diffView/useDiffViewFileSelection";
import { useDiffViewRefresh } from "../../ported/components/views/diffView/useDiffViewRefresh";
import { useDiffViewScrollAlignment } from "../../ported/components/views/diffView/useDiffViewScrollAlignment";
import { useDiffViewStackedViewport } from "../../ported/components/views/diffView/useDiffViewStackedViewport";
import { useReadingAnchor } from "../../ported/hooks/useReadingAnchor";
import { dialogOpen } from "../../ui/dialog/open-dialogs";
import { isFindRevealFor } from "../../ui/diff-data";
import type { DiffViewContentState } from "../../ui/diff-view";
import { useChangesFind } from "./changes-find";
import type { DiffScroller } from "./diff-scroller";

export type DiffScreenInput = {
  targetDirectory: string | null;
  targetFilePath: string | null;
  visible: boolean;
  diffScope: DiffScope | null;
  screenWidth: number;
  onDiffScopeChange: (scope: PendingDiffScope) => void;
  scroller: DiffScroller;
  rootRef: React.RefObject<ViewRef | null>;
  focusedFile: () => string | null;
};

const NO_PATHS: ReadonlySet<string> = new Set();
const NO_ANCHOR = () => null;
const KEEP_POSITION = () => {};

type SteppingHandlers = Parameters<Parameters<typeof useChangedFileStepping>[0]["bindShortcuts"]>[0];

const toggled = (previous: ReadonlySet<string>, path: string, on: boolean): ReadonlySet<string> => {
  if (previous.has(path) === on) return previous;
  const next = new Set(previous);
  if (on) next.add(path);
  else next.delete(path);
  return next;
};

export function useDiffScreenData(input: DiffScreenInput) {
  const { targetDirectory, targetFilePath, visible, diffScope, screenWidth, onDiffScopeChange, scroller, rootRef, focusedFile } = input;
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
  const pendingDiffFile = useUIStore((state) => state.pendingDiffFile);
  const pendingDiffStaged = useUIStore((state) => state.pendingDiffStaged);
  const pendingDiffScope = useUIStore((state) => state.pendingDiffScope);
  const setPendingDiffFile = useUIStore((state) => state.setPendingDiffFile);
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
  const [displayFile, setDisplayFile] = React.useState<string | null>(null);
  const [displayFileStaged, setDisplayFileStaged] = React.useState(false);
  const [unreviewedOnly, setUnreviewedOnly] = React.useState(false);
  const [reviewRevealPath, setReviewRevealPath] = React.useState<string | null>(null);
  const [pinnedStackedTarget, setPinnedStackedTarget] = React.useState<string | null>(null);
  const [expandedFiles, setExpandedFiles] = React.useState<Set<string>>(() => new Set());
  const [mountedStackedFiles, setMountedStackedFiles] = React.useState<Set<string>>(() => new Set());
  const [scrollRequestNonce, setScrollRequestNonce] = React.useState(0);
  const [liveRows, setLiveRows] = React.useState<ReadonlySet<string>>(NO_PATHS);
  const [fileDiffRefreshNonce, setFileDiffRefreshNonce] = React.useState<Map<string, number>>(() => new Map());
  const [workingTreeRevision, setWorkingTreeRevision] = React.useState(0);

  const scrollerRef = React.useRef(scroller.alignment);
  const pendingScrollTargetRef = React.useRef<string | null>(null);
  const pendingScrollFrameRef = React.useRef<number | null>(null);
  const shouldPinAfterAlignRef = React.useRef(false);
  const lastScrollAnchorRef = React.useRef<DiffScrollAnchor | null>(null);
  const cancelPendingScrollAlignment = React.useCallback(() => {
    pendingScrollTargetRef.current = null;
    shouldPinAfterAlignRef.current = false;
    setPinnedStackedTarget(null);
    if (pendingScrollFrameRef.current !== null) cancelAnimationFrame(pendingScrollFrameRef.current);
    pendingScrollFrameRef.current = null;
  }, []);
  const expandStackedFile = React.useCallback((path: string) => {
    setExpandedFiles((previous) => (previous.has(path) ? previous : new Set(previous).add(path)));
  }, []);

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
    lastTurnDiffs, turnDiffLoaded, turnDiffSettled, turnDiffError, retryTurnDiff, lastTurnDiffData, turnFileCount, workingFileCount, stagedFileCount,
    currentBranch, prComparison, pullRequestContext, selectedPr, prChangeRequestTerm, commitComparison, selectedCommitHash,
    qualifiedBranchBase, branchBaseSource, isBranchBaseResolved, showBranchOption, setComparisonRetryRevision,
    commentOrigin, comparison, commitFiles, commitFilesError, branchFiles, branchFilesError, loadFullComparisonDiff,
    comparisonDiffData, branchFileCount, changedFiles, changedFilePathsKey,
  } = comparisons;
  const filesReady = activeDiffScope === "turn"
    ? turnDiffLoaded
    : activeDiffScope === "branch" || activeDiffScope === "commit" || activeDiffScope === "pr"
      ? comparison.files !== null
      : status !== null;
  const handleReviewedChangeRef = React.useRef<(path: string, reviewed: boolean) => void>(() => {});
  const { reviewedPaths, toggleReviewed } = useDiffReviewedFiles({
    runtimeKey, directory: effectiveDirectory, activeDiffScope, changedFiles, filesReady, qualifiedBranchBase, currentBranch,
    selectedCommitHash, selectedPr, turnSessionId, turnId, comparisonFiles: comparison.files, lastTurnDiffData,
    onReviewedChange: (path, reviewed) => handleReviewedChangeRef.current(path, reviewed),
  });
  const visibleFiles = React.useMemo(
    () => unreviewedOnly ? changedFiles.filter((file) => !reviewedPaths.has(file.path)) : changedFiles,
    [changedFiles, reviewedPaths, unreviewedOnly],
  );
  const treeFileOrder = React.useMemo(
    () => isTreeMode ? buildDiffTreeRows(visibleFiles, new Set()).flatMap((row) => row.kind === "file" ? [row.file] : []) : [],
    [isTreeMode, visibleFiles],
  );
  const expandRequestedFile = React.useCallback((path: string) => {
    setReviewRevealPath(path);
    expandStackedFile(path);
  }, [expandStackedFile]);
  if (reviewRevealPath && filesReady) {
    if (reviewedPaths.has(reviewRevealPath)) setUnreviewedOnly(false);
    setReviewRevealPath(null);
  }

  const {
    registerSectionRef, updateViewport, handleStackedEntryExpandedChange, handleExpandOrCollapseAll, getLayoutForFile,
    currentLayoutForAllFiles,
  } = useDiffViewStackedViewport({
    effectiveDirectory, activeDiffScope, setExpandedFiles, setMountedStackedFiles, expandedFiles, lastScrollAnchorRef,
    diffFileLayout, diffLayoutPreference, screenWidth, changedFilePathsKey, changedFiles, stackedDefaultCollapsedAll: true,
    visible, cancelPendingScrollAlignment, reviewedPaths,
  });
  handleReviewedChangeRef.current = (path, reviewed) => handleStackedEntryExpandedChange(path, !reviewed);
  React.useEffect(() => scroller.onChange(updateViewport), [scroller, updateViewport]);

  useDiffViewRefresh({
    visible, effectiveDirectory, setActiveDirectory, ensureStatus, git, runtimeKey,
    captureScrollAnchor: NO_ANCHOR, restoreScrollAnchor: KEEP_POSITION, clearDiffCache, setFileDiffRefreshNonce,
    setWorkingTreeRevision, fetchStatus, fileDiffRefreshNonce, onGitRefreshHint: sessionEvents.onGitRefreshHint,
  });

  useReadingAnchor(visible && !isTreeMode ? scroller.anchor : null);

  const branchBaseKey = branchBaseSource === "chosen" ? qualifiedBranchBase : branchBaseSource && "automatic";
  const comparisonSelection = activeDiffScope === "pr" ? selectedPr
    : activeDiffScope === "commit" ? selectedCommitHash
    : activeDiffScope === "branch" ? branchBaseKey : null;
  useDiffViewNavigation({
    visible, activeDiffScope, pendingDiffScope, pendingDiffFile, setActiveDiffScope, setDisplayFile, setDisplayFileStaged,
    pendingDiffStaged, setPendingDiffFile, shouldPinAfterAlignRef, pendingScrollTargetRef, expandStackedFile: expandRequestedFile,
    setScrollRequestNonce, targetFilePath,
  });
  useDiffViewTurnNavigation({
    visible, activeDiffScope, setActiveDiffScope, setDisplayFile, setDisplayFileStaged, shouldPinAfterAlignRef,
    pendingScrollTargetRef, expandStackedFile: expandRequestedFile, setScrollRequestNonce, pendingTurnDiffFile, diffScope,
    panelSessionId: currentSessionId, setPendingTurnDiffFile, turnDiffSettled, rootDirectory, lastTurnDiffs, onDiffScopeChange,
    effectiveDirectory, repositoriesKnown: nested.repositoriesKnown, rootIsGitRepo: nested.rootIsGitRepo,
    nestedRepos: nested.nestedRepos, repositoryOptions: nested.repositoryOptions, selectNestedRepo, fetchStatus, git, changedFiles, files,
  });
  React.useEffect(() => {
    if (!displayFile || changedFiles.some((file) => file.path === displayFile)) return;
    setDisplayFile(null);
    setDisplayFileStaged(false);
  }, [changedFiles, displayFile]);
  const { scrollToFile } = useDiffViewScrollAlignment({
    getFileSection: scroller.section, diffScrollRef: scrollerRef, pendingScrollTargetRef, shouldPinAfterAlignRef,
    setPinnedStackedTarget, pendingScrollFrameRef, scrollRequestNonce,
    requestContextKey: `${effectiveDirectory ?? ""}\0${activeDiffScope}`,
    comparisonKey: status && comparisonSelection ? JSON.stringify(comparisonSelection) : null,
    visible, pinSelectedFileHeaderToTopOnNavigate: true,
  });

  const forcedStaged = activeDiffScope === "staged" ? true : activeDiffScope === "working" ? false : null;
  const { handleHeaderLayoutChange, openingEditorFilePath, handleOpenInEditor, handleRetryComparisonDiff } = useDiffViewEditor({
    setDiffLayoutForAllFiles, rootDirectory, effectiveDirectory, git, activeDiffStaged: forcedStaged ?? displayFileStaged, setDiff, files,
    openContextFileAtLine, setComparisonRetryRevision,
  });
  const { submitting, start: startReviewFlow } = useReviewFlowStart(currentSessionId, rootDirectory, () => {});

  const steppingHandlers = React.useRef<SteppingHandlers | null>(null);
  const bindShortcuts = React.useCallback((handlers: SteppingHandlers) => {
    steppingHandlers.current = handlers;
    return () => { if (steppingHandlers.current === handlers) steppingHandlers.current = null; };
  }, []);
  const readFocus = (): ChangedFileFocus => {
    const path = focusedFile();
    return {
      editing: focusedField() !== null,
      inDialog: dialogOpen(),
      surface: path ? "own" : undefined,
      reviewFile: path ? { path, staged: forcedStaged ?? false } : undefined,
    };
  };
  useKeybinds({
    diff_next_file: (event) => steppingHandlers.current?.diff_next_file(event) ?? undefined,
    diff_previous_file: (event) => steppingHandlers.current?.diff_previous_file(event) ?? undefined,
    diff_review_next_file: (event) => steppingHandlers.current?.diff_review_next_file(event) ?? undefined,
  });
  const diffScrollRef = React.useRef({ scrollTo: () => scroller.scrollToTop() });
  const { treeSelectedFile, handleSelectFileAndScroll, getFileStaged, handleSelectFile, toggleReviewedAndAdvance } = useDiffViewFileSelection({
    isTreeMode, unreviewedOnly, changedFiles: visibleFiles, treeFileOrder, displayFile, expandedFiles, expandStackedFile,
    cancelPendingScrollAlignment, setDisplayFile, setDisplayFileStaged, diffScrollRef, rootRef, shouldPinAfterAlignRef,
    pendingScrollTargetRef, setScrollRequestNonce, scrollToFile, visible, forcedStaged, displayFileStaged, reviewedPaths,
    toggleReviewed, useFileStepping: (options) => useChangedFileStepping({ ...options, readFocus, bindShortcuts }),
  });

  const contentRevisionOf = React.useCallback(
    (path: string) => workingTreeRevision + (fileDiffRefreshNonce.get(path) ?? 0),
    [fileDiffRefreshNonce, workingTreeRevision],
  );
  const find = useChangesFind({
    visible, runtimeKey, directory: effectiveDirectory, git, scope: activeDiffScope, files: changedFiles, comparisons,
    turn: JSON.stringify([turnSessionId, turnId]), hideWhitespace: diffHideWhitespace, stagedOf: getFileStaged, layoutFor: getLayoutForFile, contentRevisionOf,
  });
  const foundMatch = find.reveal?.match ?? null;
  const revealFoundFile = React.useRef<(key: string) => void>(() => {});
  revealFoundFile.current = (key) => {
    const path = changedFiles.find((file) => isFindRevealFor(file.path, key))?.path ?? key;
    if (unreviewedOnly && reviewedPaths.has(path)) setUnreviewedOnly(false);
    if (isTreeMode && path !== displayFile) {
      setDisplayFile(path);
      setDisplayFileStaged(activeDiffScope === "staged");
    }
    cancelPendingScrollAlignment();
    expandStackedFile(path);
    scrollToFile(path);
  };
  React.useEffect(() => {
    if (foundMatch) revealFoundFile.current(foundMatch.key);
  }, [foundMatch]);
  useKeybinds({ find_in_file: () => visible && !focusedField() && !dialogOpen() ? find.claimFind("surface") : false });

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
    activeDiffScope, chooseScope, comparisons, contentState, changedFiles, reviewedPaths, toggleReviewed, toggleReviewedAndAdvance,
    unreviewedOnly, setUnreviewedOnly, treeSelectedPath: treeSelectedFile?.path ?? null,
    onSelectFile: (path: string, reveal: boolean) => (reveal ? handleSelectFileAndScroll(path) : handleSelectFile(path)),
    mountedFiles: mountedStackedFiles,
    pinnedFiles: React.useMemo<ReadonlySet<string>>(() => pinnedStackedTarget ? new Set([pinnedStackedTarget]) : NO_PATHS, [pinnedStackedTarget]),
    onRowLayout: registerSectionRef,
    expandedFiles,
    onExpand: handleStackedEntryExpandedChange,
    onExpandAll: handleExpandOrCollapseAll,
    onLiveChange: (path: string, live: boolean) => setLiveRows((previous) => toggled(previous, path, live)),
    layoutFor: getLayoutForFile, currentLayoutForAllFiles, stagedOf: getFileStaged, contentRevisionOf, find,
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

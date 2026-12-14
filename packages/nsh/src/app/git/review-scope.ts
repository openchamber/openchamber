import type { Accessor } from "nsh";
import React from "react";

import { resolveFindDiff } from "@/components/views/diffFind/useDiffFind";
import type { DiffFindSource } from "@/components/views/diffFind/useDiffFind";
import type { DiffData, DiffScope } from "@/components/views/diffView/types";
import { useDiffReviewedFiles } from "@/components/views/diffView/useDiffReviewedFiles";
import { useDiffViewComparisons } from "@/components/views/diffView/useDiffViewComparisons";
import { useDiffViewEditor } from "@/components/views/diffView/useDiffViewEditor";
import { useLastTurnDiff } from "@/components/views/useLastTurnDiff";
import { useCommentJumpComparison } from "@/hooks/useReviewScopeCommentJump";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { useSelectedTurnDiff } from "@/hooks/useSelectedTurnDiff";
import { useI18n } from "@/lib/i18n";
import { useSourceControlProvider } from "@/lib/source-control/providers/registry";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";
import type { WalkthroughTarget } from "@/lib/walkthrough/types";
import { useRepositoryBinding } from "@/lib/source-control/repository-binding";
import { useGitStore, useGitStatus, useIsGitRepo } from "@/stores/useGitStore";
import { useUIStore, type PendingDiffScope } from "@/stores/useUIStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { useGitViewModel } from "../../ported/components/views/useGitViewModel";
import { useHook } from "../../state/hooks/use-hook";
import type { UnifiedReviewScopeViewProps } from "../../ui/unified-review-scope-view";
import { comparisonResultDiffData, diffDataToFileDiff, findPayloadRevision } from "../../ui/diff-data";
import { useGitFind } from "./git-find";

type Model = ReturnType<typeof useGitViewModel>;
type ReviewScope = Exclude<DiffScope, "working" | "staged" | "all">;
type ReviewInput = {
  visible: boolean;
  isWide: boolean;
  rootDirectory: string | undefined;
  effectiveDirectory: string | undefined;
  activeDiffScope: ReviewScope;
  onScopeChange: (scope: PendingDiffScope, options?: { remember?: boolean }) => void;
};

const COMMIT_PAGE_SIZE = 50;
const NO_PATHS: ReadonlySet<string> = new Set();

export const keepUnchangedPaths = (previous: ReadonlySet<string>, next: ReadonlySet<string>): ReadonlySet<string> =>
  previous.size === next.size && [...next].every((path) => previous.has(path)) ? previous : next;

function useReviewScopeData(input: ReviewInput) {
  const { visible, isWide, rootDirectory, effectiveDirectory, activeDiffScope, onScopeChange } = input;
  const { t } = useI18n();
  const { git, files, sourceControl } = useRuntimeAPIs();
  const status = useGitStatus(effectiveDirectory ?? null);
  const isGitRepo = useIsGitRepo(effectiveDirectory ?? null);
  const fetchBranches = useGitStore((state) => state.fetchBranches);
  const setDiff = useGitStore((state) => state.setDiff);
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const hideWhitespace = useUIStore((state) => state.diffHideWhitespace);
  const diffLayout = useUIStore((state) => state.diffLayoutPreference === "side-by-side" ? "side-by-side" : "inline");
  const fileLayouts = useUIStore((state) => state.diffFileLayout);
  const binding = useRepositoryBinding(effectiveDirectory, sourceControl);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const openContextFileAtLine = useUIStore((state) => state.openContextFileAtLine);
  const pendingTurnDiffFile = useUIStore((state) => state.pendingTurnDiffFile);
  const setDiffLayoutForAllFiles = useUIStore((state) => state.setDiffLayoutForAllFiles);
  const openContextPanelTab = useUIStore((state) => state.openContextPanelTab);
  const requestWalkthroughTarget = useWalkthroughStore((state) => state.requestTarget);

  const [fetchPaths, setFetchPaths] = React.useState<ReadonlySet<string>>(NO_PATHS);
  const [commitLimit, setCommitLimit] = React.useState(COMMIT_PAGE_SIZE);
  const [liveRows, setLiveRows] = React.useState<ReadonlySet<string>>(NO_PATHS);
  const onLiveRowChange = React.useCallback((path: string, live: boolean) => setLiveRows((previous) => {
    if (previous.has(path) === live) return previous;
    const next = new Set(previous);
    if (live) next.add(path);
    else next.delete(path);
    return next;
  }), []);

  const { turnId, turnSessionId, reset: resetSelectedTurn } = useSelectedTurnDiff({
    visible,
    isTurnScope: activeDiffScope === "turn",
    currentSessionId,
    request: pendingTurnDiffFile,
  });
  const { count: latestTurnFileCount } = useLastTurnDiff(currentSessionId, rootDirectory ?? undefined, {
    enabled: visible && Boolean(turnId),
    live: true,
  });
  const commentJump = useCommentJumpComparison({ takeFrom: rootDirectory, visible, scope: activeDiffScope, directory: effectiveDirectory, branch: status?.current ?? null });
  const noopSetScope = React.useCallback<React.Dispatch<React.SetStateAction<DiffScope>>>((next) => {
    const resolved = next instanceof Function ? next(activeDiffScope) : next;
    if (resolved !== "all") onScopeChange(resolved, { remember: false });
  }, [activeDiffScope, onScopeChange]);

  const comparisons = useDiffViewComparisons({
    currentSessionId: turnSessionId,
    rootDirectory,
    visible,
    activeDiffScope,
    status,
    effectiveDirectory,
    binding,
    setActiveDiffScope: noopSetScope,
    onDiffScopeChange: React.useCallback((scope: PendingDiffScope) => onScopeChange(scope, { remember: false }), [onScopeChange]),
    fetchBranches,
    git,
    isGitRepo,
    diffScope: activeDiffScope,
    turnId,
    expandedFiles: fetchPaths,
    liveStackedFiles: isWide ? undefined : liveRows,
    t,
    commitLimit,
    commentJump,
  });
  const {
    changedFiles, comparisonRangeKey, comparisonPathRevisions, comparisonDiffData, lastTurnDiffData,
    fetchComparisonDiffEntry, loadFullComparisonDiff,
  } = comparisons;
  const turn = activeDiffScope === "turn";
  const buildSources = React.useCallback((isFullContext: (path: string) => boolean): DiffFindSource[] => changedFiles.map(({ path }) => {
    const full = isFullContext(path);
    const turnDiff = lastTurnDiffData.get(path);
    const comparison = comparisonDiffData.get(path);
    return {
      filePath: path,
      layout: fileLayouts[path] ?? diffLayout,
      revision: JSON.stringify([hideWhitespace, full, turn ? findPayloadRevision(turnDiff) : comparisonPathRevisions?.get(path)]),
      load: async () => {
        if (turn) return resolveFindDiff(turnDiff ? diffDataToFileDiff(path, turnDiff) : null, hideWhitespace);
        const cached = !full && comparison ? comparisonResultDiffData(path, comparison) : null;
        if (cached) return resolveFindDiff(diffDataToFileDiff(path, cached), hideWhitespace);
        const result = full && loadFullComparisonDiff ? await loadFullComparisonDiff(path) : await fetchComparisonDiffEntry(path);
        if (result.status === "error") throw new Error(result.message);
        const data = comparisonResultDiffData(path, result);
        return resolveFindDiff(data ? diffDataToFileDiff(path, data) : null, hideWhitespace);
      },
    };
  }), [changedFiles, comparisonDiffData, comparisonPathRevisions, diffLayout, fetchComparisonDiffEntry, fileLayouts, hideWhitespace, lastTurnDiffData, loadFullComparisonDiff, turn]);
  const find = useGitFind(buildSources, visible && changedFiles.length > 0,
    JSON.stringify([runtimeKey, effectiveDirectory, activeDiffScope, turn ? [turnSessionId, turnId] : comparisonRangeKey]));
  const match = find.reveal?.match;
  const revealRequest = React.useMemo(() => find.reveal
    ? { path: find.reveal.match.key, nonce: find.reveal.match.nonce, mounted: find.reveal.mounted }
    : undefined, [find.reveal]);

  const prDescriptor = useSourceControlProvider(comparisons.prComparison.provider);
  const { openingEditorFilePath, handleOpenInEditor, handleRetryComparisonDiff } = useDiffViewEditor({
    setDiffLayoutForAllFiles,
    rootDirectory,
    effectiveDirectory,
    git,
    activeDiffStaged: false,
    setDiff,
    files,
    openContextFileAtLine,
    setComparisonRetryRevision: comparisons.setComparisonRetryRevision,
  });

  const { reviewedPaths, toggleReviewed } = useDiffReviewedFiles({
    runtimeKey, directory: effectiveDirectory, activeDiffScope, changedFiles: comparisons.changedFiles,
    filesReady: activeDiffScope === "turn" ? comparisons.turnDiffLoaded : comparisons.comparison.files !== null,
    qualifiedBranchBase: comparisons.qualifiedBranchBase, currentBranch: comparisons.currentBranch,
    selectedCommitHash: comparisons.selectedCommitHash, selectedPr: comparisons.selectedPr, turnSessionId, turnId,
    comparisonFiles: comparisons.comparison.files, lastTurnDiffData: comparisons.lastTurnDiffData,
  });

  const openWalkthrough = () => {
    const directory = effectiveDirectory ?? "";
    const { selectedCommitHash, qualifiedBranchBase, currentBranch, selectedPr, pullRequestContext } = comparisons;
    const localSource: WalkthroughTarget = {
      source: activeDiffScope === "commit" && selectedCommitHash ? {
        kind: "commit",
        hash: selectedCommitHash,
      } : activeDiffScope === "branch" && qualifiedBranchBase && currentBranch ? {
        kind: "branch",
        baseRef: qualifiedBranchBase,
        headRef: currentBranch,
      } : {
        kind: "working-tree",
        scope: "all",
      },
    };
    requestWalkthroughTarget(
      directory,
      activeDiffScope === "pr" && selectedPr && pullRequestContext
        ? { source: selectedPr, context: pullRequestContext }
        : localSource,
    );
    openContextPanelTab(rootDirectory ?? directory, { mode: "walkthrough", targetDirectory: null });
  };

  return {
    comparisons,
    onOpenWalkthrough: openWalkthrough,
    selectedTurn: { turnId: turnId ?? null, reset: resetSelectedTurn },
    latestTurnFileCount,
    primaryRemote: binding.contexts[0]?.primaryRemote ?? null,
    providerDescriptor: prDescriptor,
    changeRequestReference: comparisons.selectedPr ? formatChangeRequestReference(prDescriptor, comparisons.selectedPr.number) : undefined,
    reviewedPaths,
    onToggleReviewed: (path: string, diff: DiffData | null) => toggleReviewed(path, diff),
    onFetchPathsChange: (paths: ReadonlySet<string>) => setFetchPaths((previous) => keepUnchangedPaths(previous, paths)),
    onCommitLimitChange: setCommitLimit,
    onLiveRowChange,
    openingEditorFilePath,
    onOpenInEditor: handleOpenInEditor,
    onRetryComparisonDiff: handleRetryComparisonDiff,
    find: changedFiles.length > 0 ? find.bar : undefined,
    findRevealKey: match?.key ?? null,
    revealRequest,
    entryActions: (path: string) => ({
      registerViewerRef: find.registerViewer,
      onFindWordRequest: find.openOnWord,
      onFullContextChange: find.onFullContextChange,
      findReveal: match?.key === path ? match : null,
    }),
  };
}

export function useReviewScope(model: Accessor<Model>, active: () => boolean): Accessor<UnifiedReviewScopeViewProps> {
  const input = (): ReviewInput => {
    const m = model();
    return {
      visible: active() && m.activeScope !== "working",
      isWide: m.isWide,
      rootDirectory: m.currentDirectory,
      effectiveDirectory: m.gitDirectory ?? m.currentDirectory,
      activeDiffScope: m.activeScope === "working" ? "turn" : m.activeScope,
      onScopeChange: m.handleScopeChange,
    };
  };
  const data = useHook(() => useReviewScopeData(input()));
  return () => {
    const m = model();
    const shown = input();
    return {
      ...data(),
      unreviewedOnly: m.unreviewedOnly,
      onChangeUnreviewedOnly: m.setUnreviewedOnly,
      visible: shown.visible,
      isWide: m.isWide,
      rootDirectory: m.currentDirectory,
      effectiveDirectory: shown.effectiveDirectory,
      repositoryOptions: m.pickerRepositories ?? m.repositoryOptions ?? undefined,
      repositoryName: m.headerRepositoryName,
      onSelectRepository: m.pickerRepositories ? m.selectHeaderRepository : undefined,
      activeDiffScope: shown.activeDiffScope,
      onScopeChange: m.handleScopeChange,
      totalWorkingFileCount: m.totalWorkingFileCount,
      onStartReview: m.currentSessionId ? () => m.setReviewDialogOpen(true) : undefined,
      reviewSubmitting: m.reviewFlowSubmitting,
      onCopyCommitHash: m.handleCopyCommitHash,
      onCommitConflict: m.handleCommitConflict,
      onCommitActionSuccess: m.handleCommitActionSuccess,
      branchDivider: m.historyBranchDivider,
      rootIsGitRepo: m.rootIsGitRepo,
      nestedRepos: m.nestedRepos,
      isVSCode: m.runtime.isVSCode,
    };
  };
}

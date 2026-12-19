import { untracked, windowSize } from "nsh";
import type { ViewRef } from "nsh";

import { createRef } from "react";

import type { FileEntry } from "@/components/views/diffView/types";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { sessionEvents } from "@/lib/sessionEvents";
import type { ContextPanelTab } from "@/stores/ui/types";
import type { PendingDiffScope } from "@/stores/useUIStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useGitStore } from "@/stores/useGitStore";

import { useHook } from "../../state/hooks/use-hook";
import { EMPTY_COMPARISON_DIFF } from "../../ui/diff-data";
import { DiffView } from "../../ui/diff-view";
import { ChangeReviewContext } from "../../ui/change-review";
import { hunkApplier, storeDiffReader } from "../git/diff-reads";
import { useDiffScreenData } from "./diff-screen-data";
import { createDiffScroller } from "./diff-scroller";

export type DiffScreenProps = {
  tab: () => ContextPanelTab;
  visible: () => boolean;
  testID?: string;
};

export function DiffScreen(props: DiffScreenProps) {
  const scopeOfTab = () => props.tab().diffScope ?? (props.tab().stagedDiff ? "staged" : null);
  const changeScope = (scope: PendingDiffScope) => {
    const tab = props.tab();
    const key = normalizeContextPanelDirectoryKey(untracked(data).panelDirectory ?? "");
    if (!key) return;
    useUIStore.getState().openContextPanelTab(key, {
      mode: "diff", targetPath: tab.targetPath, targetDirectory: tab.targetDirectory, stagedDiff: scope === "staged", diffScope: scope,
    });
  };
  const scroller = createDiffScroller();
  const rootRef = createRef<ViewRef>();
  let focusedRow: string | null = null;
  const data = useHook(() => useDiffScreenData({
    targetDirectory: props.tab().targetDirectory,
    targetFilePath: props.tab().targetPath,
    visible: props.visible(),
    diffScope: scopeOfTab(),
    screenWidth: windowSize().width,
    onDiffScopeChange: changeScope,
    scroller,
    rootRef,
    focusedFile: () => focusedRow,
  }));

  const readLocalDiff = storeDiffReader(() => data().git ?? null);
  const applyHunk = hunkApplier(() => data().git ?? null, getRuntimeKey, async (target, path) => {
    sessionEvents.requestGitRefresh({ directory: target, paths: [path] });
    await useGitStore.getState().fetchStatus(target, data().git);
  });

  const comparisonScope = () => {
    const scope = data().activeDiffScope;
    return scope === "branch" || scope === "commit" || scope === "pr";
  };
  const entryProps = (file: FileEntry) => {
    const d = data();
    const scope = d.activeDiffScope;
    return {
      layout: d.layoutFor(file),
      staged: d.stagedOf(file.path),
      contentRevision: d.contentRevisionOf(file.path),
      registerViewerRef: d.find.registerViewer,
      onFindWordRequest: d.find.openOnWord,
      onFullContextChange: d.find.onFullContextChange,
      findReveal: d.find.reveal?.match ?? null,
      comparisonDiff: comparisonScope() ? d.comparisonDiffData.get(file.path) ?? EMPTY_COMPARISON_DIFF : undefined,
      commentOrigin: d.commentOrigin,
      onRetryComparisonDiff: d.handleRetryComparisonDiff,
      loadFullComparisonDiff: d.loadFullComparisonDiff,
      initialDiffData: scope === "turn" ? d.lastTurnDiffData.get(file.path) ?? null : null,
      showOpenInEditorAction: scope !== "turn" && !d.foreign && !(scope === "pr" && d.comparisons.selectedPr?.linked),
      isOpeningInEditor: d.openingEditorFilePath === file.path,
      onOpenInEditor: d.handleOpenInEditor,
      onToggleReviewed: d.toggleReviewedAndAdvance,
      readLocalDiff,
      applyHunk,
    };
  };

  const findBar = () => {
    const { find, focusNonce } = data().find.bar;
    return {
      testID: props.testID ? `${props.testID}-find` : undefined,
      isOpen: find.isOpen, query: find.query, onQueryChange: find.setQuery, total: find.matches.length, currentIndex: find.currentIndex,
      isSearching: find.isSearching, failedCount: find.failedCount, focusNonce, onNext: find.next, onPrevious: find.previous, onClose: find.close,
    };
  };
  const reviewSubmit = () => {
    const { changeRequestReview: review, reviewProvider: provider } = data().comparisons;
    return review && provider ? { review, provider } : null;
  };
  const d = () => data();
  const c = () => data().comparisons;
  const effective = () => data().effectiveDirectory ?? null;
  return (
    <ChangeReviewContext.Provider value={() => c().changeRequestReview ?? null}>
      <DiffView
        testID={props.testID}
        directory={props.tab().targetDirectory}
        effectiveDirectory={effective()}
        visible={props.visible()}
        hideStackedFileSidebar
        stackedDefaultCollapsedAll
        pinSelectedFileHeaderToTopOnNavigate
        showOpenInEditorAction
        flushContent
        diffScope={d().activeDiffScope}
        onDiffScopeChange={(scope: PendingDiffScope) => d().chooseScope(scope)}
        targetFilePath={props.tab().targetPath}
        contentState={d().contentState}
        changedFiles={d().changedFiles}
        scopeSelector={d().scopeCounts}
        repositoryPicker={d().nested.repositoryOptions ? {
          repositories: d().nested.repositoryOptions ?? [],
          selectedRepository: d().nested.gitDirectory ?? null,
          onSelectRepository: d().selectNestedRepo,
          repositoryRoot: d().rootDirectory ?? undefined,
        } : null}
        branchComparison={d().activeDiffScope === "branch" ? {
          branches: c().branches?.all ?? [],
          defaultBranches: c().branches?.defaultBranches,
          primaryRemote: d().binding.contexts[0]?.primaryRemote,
          currentBranch: c().currentBranch,
          base: c().qualifiedBranchBase,
          automatic: c().branchBaseSource !== "chosen",
          onSelect: (base: string) => {
            const directory = effective();
            const branch = c().currentBranch;
            if (directory && branch) c().setBaseOverride(directory, branch, base);
          },
          onSelectAutomatic: () => {
            const directory = effective();
            const branch = c().currentBranch;
            if (directory && branch) c().clearBaseOverride(directory, branch);
          },
        } : null}
        commitComparison={d().activeDiffScope === "commit" ? {
          commits: c().commitComparison.commits,
          selectedHash: c().selectedCommitHash,
          loading: c().commitComparison.loading,
          error: c().commitComparison.error,
          onSelect: c().commitComparison.select,
          onRefresh: () => void c().commitComparison.refresh(),
        } : null}
        pullRequestComparison={d().activeDiffScope === "pr" ? { comparison: c().prComparison } : null}
        prRefresh={d().activeDiffScope === "pr" && c().selectedPr ? { loading: c().comparison.loading, refresh: () => void c().comparison.refresh() } : undefined}
        reviewSubmit={reviewSubmit()}
        qualifiedBranchBase={c().qualifiedBranchBase}
        toolbar={d().toolbar}
        isMobile={d().isMobile}
        isMobileLayout={d().isMobileLayout}
        showReviewAction={d().showReviewAction}
        reviewFlow={d().reviewFlow}
        showWalkthroughButton={d().showWalkthroughButton}
        openWalkthrough={d().openWalkthrough}
        treeMode={d().isTreeMode}
        selectedFile={d().isTreeMode ? d().treeSelectedPath : undefined}
        onSelectFile={d().onSelectFile}
        unreviewedOnly={d().unreviewedOnly}
        onChangeUnreviewedOnly={d().setUnreviewedOnly}
        mountedFiles={d().mountedFiles}
        pinnedFiles={d().pinnedFiles}
        nearFiles={scroller.near()}
        onRootRef={(node: ViewRef) => { rootRef.current = node; }}
        onScrollRef={scroller.setNode}
        onScroll={scroller.setScroll}
        onViewportHeight={scroller.setHeight}
        onReaderInput={scroller.readerInput}
        onRowFocus={(path: string, focused: boolean) => {
          if (focused) focusedRow = path;
          else if (focusedRow === path) focusedRow = null;
        }}
        onRowLayout={(path, bounds) => {
          scroller.setRow(path, bounds);
          d().onRowLayout(path, bounds);
        }}
        expandedFiles={d().expandedFiles}
        onExpand={d().onExpand}
        onExpandAll={d().onExpandAll}
        onLiveChange={d().onLiveChange}
        reviewedPaths={d().reviewedPaths}
        onToggleReviewed={d().toggleReviewed}
        entryProps={entryProps}
        find={findBar()}
      />
    </ChangeReviewContext.Provider>
  );
}

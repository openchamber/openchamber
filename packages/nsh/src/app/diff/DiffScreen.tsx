import { untracked, windowSize } from "nsh";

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
import { hunkApplier, localDiffReader } from "../git/diff-reads";
import { useDiffScreenData } from "./diff-screen-data";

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
  const data = useHook(() => useDiffScreenData({
    targetDirectory: props.tab().targetDirectory,
    visible: props.visible(),
    diffScope: scopeOfTab(),
    screenWidth: windowSize().width,
    onDiffScopeChange: changeScope,
  }));

  const readLocalDiff = localDiffReader(
    () => data().git ?? null,
    (target) => void useGitStore.getState().fetchStatus(target, data().git),
  );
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
      staged: d.stagedOf(),
      contentRevision: d.workingTreeRevision + (d.fileDiffRefreshNonce.get(file.path) ?? 0),
      comparisonDiff: comparisonScope() ? d.comparisonDiffData.get(file.path) ?? EMPTY_COMPARISON_DIFF : undefined,
      commentOrigin: d.commentOrigin,
      onRetryComparisonDiff: d.handleRetryComparisonDiff,
      loadFullComparisonDiff: d.loadFullComparisonDiff,
      initialDiffData: scope === "turn" ? d.lastTurnDiffData.get(file.path) ?? null : null,
      showOpenInEditorAction: scope !== "turn" && !d.foreign && !(scope === "pr" && d.comparisons.selectedPr?.linked),
      isOpeningInEditor: d.openingEditorFilePath === file.path,
      onOpenInEditor: d.handleOpenInEditor,
      onToggleReviewed: d.toggleReviewed,
      readLocalDiff,
      applyHunk,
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
        expandedFiles={d().expandedFiles}
        onExpand={d().onExpand}
        onExpandAll={d().onExpandAll}
        onLiveChange={d().onLiveChange}
        reviewedPaths={d().reviewedPaths}
        onToggleReviewed={d().toggleReviewed}
        entryProps={entryProps}
      />
  );
}

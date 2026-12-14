import type { ViewRef } from "nsh";

import type { useDiffViewFind as useWebDiffViewFind } from "@/components/views/diffView/useDiffViewFind";
import type { DiffData, FileEntry } from "@/components/views/diffView/types";
import type { useReviewScopeDiffNavigation as useWebReviewNavigation } from "@/components/views/git/useReviewScopeDiffNavigation";

import { useCallback, useEffect, useMemo, useRef } from "../../../../state/hooks/react";

type NativeRootRef = { current: ViewRef | null };
type FindOptions = Omit<Parameters<typeof useWebDiffViewFind>[0], "diffRootRef"> & { diffRootRef: NativeRootRef };
type FindResult = ReturnType<typeof useWebDiffViewFind>;
type SteppingOptions = {
  visible: boolean;
  rootRef: NativeRootRef;
  files: readonly FileEntry[];
  currentIndex: number;
  onStep: (file: FileEntry) => void;
  review: {
    path: (file: FileEntry) => string;
    isReviewed: (file: FileEntry) => boolean;
    toggle: (file: FileEntry, diff: DiffData | null) => void;
  };
};

type NativeNavigation = {
  useDiffViewFind: (options: FindOptions) => FindResult;
  useChangedFileStepping: (options: SteppingOptions) => (file: FileEntry, diff: DiffData | null) => void;
  filesInTreeOrder: (files: FileEntry[]) => FileEntry[];
};

const noRefresh: ReadonlyMap<string, number> = new Map();
const ignore = () => {};
const notStaged = () => false;

export function useReviewScopeDiffNavigation(
  options: Parameters<typeof useWebReviewNavigation>[0],
  native: NativeNavigation,
) {
  const {
    directory, git, visible: panelVisible, filesShown, isWide, scope, changedFiles, currentPath,
    reveal, revealStep, reviewedPaths, toggleReviewed, getLayoutForFile, diffHideWhitespace,
    lastTurnDiffData, comparisonDiffData, comparisonRangeKey, comparisonPathRevisions, loadFullComparisonDiff,
    fetchComparisonDiffEntry, comparisonKey, cancelScrollHold,
  } = options;
  const visible = panelVisible && filesShown;
  const rootRef = useRef<ViewRef | null>(null);
  const getFindLayout = useCallback((file: FileEntry) => getLayoutForFile(file.path), [getLayoutForFile]);
  const {
    handleFullContextChange, diffFind, findReveal, registerViewerRef,
    handleFindWordRequest, findFocusNonce, scrollToLocation,
  } = native.useDiffViewFind({
    effectiveDirectory: directory,
    git,
    diffHideWhitespace,
    activeDiffScope: scope,
    workingTreeRevision: 0,
    fileDiffRefreshNonce: noRefresh,
    displayFile: null,
    setDisplayFile: ignore,
    setDisplayFileStaged: ignore,
    expandStackedFile: reveal,
    diffRootRef: rootRef,
    lastTurnDiffData,
    comparisonDiffData,
    comparisonRangeKey,
    comparisonPathRevisions,
    loadFullComparisonDiff,
    fetchComparisonDiffEntry,
    changedFiles,
    getLayoutForFile: getFindLayout,
    getFileStaged: notStaged,
    scrollToFile: ignore,
    cancelScrollHold,
    isTreeMode: false,
    visible,
    comparisonKey,
  });
  const { close: closeFind } = diffFind;
  useEffect(() => {
    if (!filesShown) closeFind();
  }, [closeFind, filesShown]);

  const { filesInTreeOrder } = native;
  const stepFiles = useMemo(() => isWide ? filesInTreeOrder(changedFiles) : changedFiles, [changedFiles, filesInTreeOrder, isWide]);
  const toggleAndAdvance = native.useChangedFileStepping({
    visible,
    rootRef,
    files: stepFiles,
    currentIndex: currentPath ? stepFiles.findIndex((file) => file.path === currentPath) : -1,
    onStep: (file) => revealStep(file.path),
    review: {
      path: (file) => file.path,
      isReviewed: (file) => reviewedPaths.has(file.path),
      toggle: (file, diff) => toggleReviewed(file.path, diff),
    },
  });

  return {
    rootRef, diffFind, findReveal, findFocusNonce, scrollToLocation,
    findPropsFor: (path: string) => ({
      registerViewerRef,
      onFindWordRequest: handleFindWordRequest,
      onFullContextChange: handleFullContextChange,
      findReveal: findReveal && (findReveal.key === path || (path.endsWith("/") && findReveal.key.startsWith(path)))
        ? findReveal
        : null,
    }),
    toggleReviewedAndAdvance: (path: string, diff: DiffData | null) => {
      const file = stepFiles.find((entry) => entry.path === path);
      if (file) toggleAndAdvance(file, diff);
    },
  };
}

import React from 'react';
import { useStableCallback } from '@/hooks/useStableCallback';
import type { GitAPI } from '@/lib/api/types';
import { buildDiffTreeRows } from '../diffFileTree';
import { isFindRevealFor } from '../diffView/diffData';
import type { DiffFileLayout, DiffLayoutFile } from '../diffView/diffLayout';
import { useDiffViewFind } from '../diffView/useDiffViewFind';
import { useChangedFileStepping } from '../diffView/useChangedFileStepping';
import type { ComparisonDiffResult, DiffData, DiffScope, FileEntry } from '../diffView/types';

const NO_REFRESH_NONCE: ReadonlyMap<string, number> = new Map();
const ignore = () => {};
const notStaged = () => false;
const noScroll = () => true;

export function useReviewScopeDiffNavigation(options: {
  directory: string | undefined;
  git: GitAPI;
  visible: boolean;
  filesShown: boolean;
  isWide: boolean;
  scope: DiffScope;
  changedFiles: FileEntry[];
  currentPath: string | null;
  reviewedPaths: ReadonlySet<string>;
  toggleReviewed: (path: string, diff: DiffData | null) => void;
  reveal: (path: string) => void;
  revealStep: (path: string) => void;
  getLayoutForFile: (file: DiffLayoutFile) => DiffFileLayout;
  diffHideWhitespace: boolean;
  lastTurnDiffData: ReadonlyMap<string, DiffData>;
  comparisonDiffData: ReadonlyMap<string, ComparisonDiffResult>;
  comparisonRangeKey: string | null;
  comparisonPathRevisions?: ReadonlyMap<string, string>;
  loadFullComparisonDiff: ((path: string) => Promise<ComparisonDiffResult>) | undefined;
  fetchComparisonDiffEntry: (path: string, fullContext?: boolean) => Promise<ComparisonDiffResult>;
  comparisonKey?: string | null;
  cancelScrollHold: () => void;
}) {
  const {
    directory, git, visible: panelVisible, filesShown, isWide, scope, changedFiles, currentPath, reveal, getLayoutForFile,
    diffHideWhitespace, lastTurnDiffData, comparisonDiffData, comparisonRangeKey, comparisonPathRevisions, loadFullComparisonDiff,
    fetchComparisonDiffEntry, comparisonKey, cancelScrollHold, revealStep, reviewedPaths, toggleReviewed,
  } = options;
  const visible = panelVisible && filesShown;
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  const {
    handleFullContextChange, diffFind, findReveal, registerViewerRef, handleFindWordRequest, findFocusNonce, scrollToLocation,
  } = useDiffViewFind({
    effectiveDirectory: directory,
    git,
    diffHideWhitespace,
    activeDiffScope: scope,
    workingTreeRevision: 0,
    fileDiffRefreshNonce: NO_REFRESH_NONCE,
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
    getLayoutForFile,
    getFileStaged: notStaged,
    scrollToFile: noScroll,
    cancelScrollHold,
    isTreeMode: false,
    visible,
    comparisonKey,
  });

  const { close: closeFind } = diffFind;
  React.useEffect(() => {
    if (!filesShown) closeFind();
  }, [closeFind, filesShown]);

  const stepFiles = React.useMemo(() => (isWide
    ? buildDiffTreeRows(changedFiles, new Set()).flatMap((row) => (row.kind === 'file' ? [row.file] : []))
    : changedFiles), [changedFiles, isWide]);
  const toggleAndAdvance = useChangedFileStepping({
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

  const findPropsFor = (path: string) => ({
    registerViewerRef,
    onFindWordRequest: handleFindWordRequest,
    onFullContextChange: handleFullContextChange,
    findReveal: findReveal && isFindRevealFor(path, findReveal.key) ? findReveal : null,
  });

  const toggleReviewedAndAdvance = useStableCallback((path: string, diff: DiffData | null) => {
    const file = stepFiles.find((entry) => entry.path === path);
    if (file) toggleAndAdvance(file, diff);
  });

  return { rootRef, diffFind, findReveal, findFocusNonce, findPropsFor, scrollToLocation, toggleReviewedAndAdvance };
}

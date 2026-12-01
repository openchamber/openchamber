import React from 'react';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { GitStatus } from '@/lib/api/types';
import type { DiffFindWordRequest, PierreDiffViewerHandle } from '../PierreDiffViewer';
import { isFindRevealFor, toWorkingFileEntry } from '../diffView/diffData';
import { useDiffViewFind } from '../diffView/useDiffViewFind';
import { useChangedFileStepping } from '../diffView/useChangedFileStepping';
import type { ComparisonDiffResult, DiffData, DiffFindReveal, FileEntry } from '../diffView/types';
import type { WorkingReviewedFiles } from './useWorkingReviewedFiles';
import { entryOf, type WorkingChangesGroup } from './workingChangeGroups';
import { parseWorkingEntryKey, sameWorkingEntry, sectionEntryKey, workingEntryKey, workingSectionId, type WorkingEntry } from './workingEntry';

const NO_TURN_DIFFS: ReadonlyMap<string, DiffData> = new Map();
const NO_COMPARISON_DIFFS: ReadonlyMap<string, ComparisonDiffResult> = new Map();
const noComparisonDiff = (): Promise<ComparisonDiffResult> => Promise.resolve({ status: 'error', message: 'No comparison in working changes' });
const ignore = () => {};

export type WorkingEntryFindProps = {
  registerViewerRef: (path: string, handle: PierreDiffViewerHandle | null) => void;
  onFindWordRequest: (path: string, request: DiffFindWordRequest) => void;
  onFullContextChange: (path: string, full: boolean) => void;
  findReveal: DiffFindReveal | null;
};

export function useWorkingDiffNavigation(options: {
  scopeDirectory: string;
  visible: boolean;
  groups: readonly WorkingChangesGroup[];
  diffStatsOf: (repository: string) => GitStatus['diffStats'];
  getLayoutForFile: (path: string) => 'inline' | 'side-by-side';
  diffHideWhitespace: boolean;
  contentRevisionOf: (repository: string, path: string) => number;
  currentEntry: WorkingEntry | null;
  review: WorkingReviewedFiles;
  focus: (entry: WorkingEntry) => void;
  expandEntry: (entry: WorkingEntry) => void;
  cancelScrollHold: () => void;
  rootRef: React.RefObject<HTMLDivElement | null>;
}) {
  const {
    scopeDirectory, visible, groups, diffStatsOf, getLayoutForFile, diffHideWhitespace,
    contentRevisionOf, currentEntry, review, focus, expandEntry, cancelScrollHold, rootRef,
  } = options;
  const { git } = useRuntimeAPIs();

  const [shown, setShown] = React.useState({ visible, count: 0 });
  if (shown.visible !== visible) setShown({ visible, count: shown.count + (visible ? 1 : 0) });

  const { findFiles, findKeys, stepOrder } = React.useMemo(() => {
    const keys = new Map<FileEntry, string>();
    const entries: WorkingEntry[] = [];
    const files = groups.flatMap((group) => group.entries.map((file) => {
      const fileEntry = toWorkingFileEntry(file, group.statsScope, diffStatsOf(group.repository));
      const entry = entryOf(group, file.path);
      keys.set(fileEntry, workingEntryKey(entry));
      entries.push(entry);
      return fileEntry;
    }));
    return { findFiles: files, findKeys: keys, stepOrder: entries };
  }, [diffStatsOf, groups]);
  const findRevisions = React.useMemo(() => new Map(stepOrder.map((entry) => (
    [workingEntryKey(entry), contentRevisionOf(entry.repository, entry.path)]
  ))), [contentRevisionOf, stepOrder]);
  const findKeyOf = React.useCallback((file: FileEntry) => findKeys.get(file) ?? file.path, [findKeys]);

  const getFileStaged = React.useCallback((key: string) => parseWorkingEntryKey(key)?.section === 'staged', []);
  const directoryOf = React.useCallback((key: string) => parseWorkingEntryKey(key)?.repository, []);
  const getFindLayout = React.useCallback((file: FileEntry) => getLayoutForFile(file.path), [getLayoutForFile]);
  const revealFile = React.useCallback((key: string) => {
    const entry = parseWorkingEntryKey(key);
    if (entry) expandEntry(entry);
  }, [expandEntry]);
  const scrollToFile = React.useCallback(() => true, []);

  const {
    handleFullContextChange, diffFind, findReveal, registerViewerRef, handleFindWordRequest, findFocusNonce,
  } = useDiffViewFind({
    effectiveDirectory: scopeDirectory,
    directoryOf,
    git,
    diffHideWhitespace,
    activeDiffScope: 'working',
    workingTreeRevision: shown.count,
    fileDiffRefreshNonce: findRevisions,
    displayFile: null,
    setDisplayFile: ignore,
    setDisplayFileStaged: ignore,
    expandStackedFile: revealFile,
    diffRootRef: rootRef,
    lastTurnDiffData: NO_TURN_DIFFS,
    comparisonDiffData: NO_COMPARISON_DIFFS,
    comparisonRangeKey: null,
    loadFullComparisonDiff: undefined,
    fetchComparisonDiffEntry: noComparisonDiff,
    changedFiles: findFiles,
    getLayoutForFile: getFindLayout,
    getFileStaged,
    scrollToFile,
    cancelScrollHold,
    isTreeMode: false,
    visible,
    findKeyOf,
  });

  const handlersIn = React.useMemo(() => {
    const known = new Map<string, Omit<WorkingEntryFindProps, 'findReveal'>>();
    return (sectionId: string) => {
      const handlers = known.get(sectionId) ?? {
        registerViewerRef: (path: string, handle: PierreDiffViewerHandle | null) => registerViewerRef(sectionEntryKey(sectionId, path), handle),
        onFindWordRequest: (path: string, request: DiffFindWordRequest) => handleFindWordRequest(sectionEntryKey(sectionId, path), request),
        onFullContextChange: (path: string, full: boolean) => handleFullContextChange(sectionEntryKey(sectionId, path), full),
      };
      known.set(sectionId, handlers);
      return handlers;
    };
  }, [handleFindWordRequest, handleFullContextChange, registerViewerRef]);
  const revealed = React.useMemo(() => {
    const entry = findReveal ? parseWorkingEntryKey(findReveal.key) : null;
    return entry && findReveal
      ? { sectionId: workingSectionId(entry.repository, entry.section), reveal: { key: entry.path, nonce: findReveal.nonce } }
      : null;
  }, [findReveal]);

  const findPropsFor = (entry: WorkingEntry): WorkingEntryFindProps => {
    const sectionId = workingSectionId(entry.repository, entry.section);
    const reveals = revealed?.sectionId === sectionId && isFindRevealFor(entry.path, revealed.reveal.key);
    return { ...handlersIn(sectionId), findReveal: reveals ? revealed.reveal : null };
  };

  const toggleAndAdvance = useChangedFileStepping({
    visible,
    rootRef,
    files: stepOrder,
    currentIndex: currentEntry ? stepOrder.findIndex((entry) => sameWorkingEntry(entry, currentEntry)) : -1,
    onStep: focus,
    review: {
      path: (entry) => entry.path,
      staged: (entry) => entry.section === 'staged',
      directory: (entry) => entry.repository,
      isReviewed: review.isReviewed,
      toggle: review.toggleReviewed,
    },
  });

  return { diffFind, findFocusNonce, findPropsFor, toggleAndAdvance };
}

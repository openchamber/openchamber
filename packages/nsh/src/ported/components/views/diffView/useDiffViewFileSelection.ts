import { useCallback, useEffect } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { ScrollRef, ViewRef } from "nsh";

import type { DiffData, FileEntry } from "@/components/views/diffView/types";

type SetState<T> = Dispatch<SetStateAction<T>>;
type Stepping = {
  visible: boolean;
  files: readonly FileEntry[];
  currentIndex: number;
  rootRef: RefObject<ViewRef | null>;
  onStep: (file: FileEntry) => void;
  review: {
    path: (file: FileEntry) => string;
    isReviewed: (file: FileEntry) => boolean;
    toggle: (file: FileEntry, diff: DiffData | null) => void;
  };
};

interface DiffViewFileSelectionOptions {
  isTreeMode: boolean;
  unreviewedOnly: boolean;
  changedFiles: FileEntry[];
  treeFileOrder: readonly FileEntry[];
  displayFile: string | null;
  expandedFiles: Set<string>;
  expandStackedFile: (path: string) => void;
  cancelPendingScrollAlignment: () => void;
  setDisplayFile: SetState<string | null>;
  setDisplayFileStaged: SetState<boolean>;
  diffScrollRef: RefObject<Pick<ScrollRef, "scrollTo"> | null>;
  rootRef: RefObject<ViewRef | null>;
  shouldPinAfterAlignRef: RefObject<boolean>;
  pendingScrollTargetRef: RefObject<string | null>;
  setScrollRequestNonce: SetState<number>;
  scrollToFile: (path: string) => boolean;
  visible: boolean;
  forcedStaged: boolean | null;
  displayFileStaged: boolean;
  reviewedPaths: ReadonlySet<string>;
  toggleReviewed: (path: string, diff: DiffData | null) => void;
  useFileStepping: (options: Stepping) => (file: FileEntry, diff: DiffData | null) => void;
}

export function useDiffViewFileSelection({
  isTreeMode, unreviewedOnly, changedFiles, treeFileOrder, displayFile, expandedFiles, expandStackedFile,
  cancelPendingScrollAlignment, setDisplayFile, setDisplayFileStaged, diffScrollRef, rootRef,
  shouldPinAfterAlignRef, pendingScrollTargetRef, setScrollRequestNonce, scrollToFile, visible,
  forcedStaged, displayFileStaged, reviewedPaths, toggleReviewed, useFileStepping,
}: DiffViewFileSelectionOptions) {
  const getFileStaged = useCallback(
    (path: string) => forcedStaged ?? (displayFileStaged && path === displayFile),
    [displayFile, displayFileStaged, forcedStaged],
  );
  const navigationFiles = isTreeMode ? treeFileOrder : changedFiles;
  const treeSelectedFile = isTreeMode
    ? treeFileOrder.find((file) => file.path === displayFile)
      ?? (unreviewedOnly && displayFile && reviewedPaths.has(displayFile) ? null : treeFileOrder[0] ?? null)
    : null;
  const treeSelectedPath = treeSelectedFile?.path ?? null;
  useEffect(() => {
    if (treeSelectedPath && !expandedFiles.has(treeSelectedPath)) expandStackedFile(treeSelectedPath);
  }, [expandStackedFile, expandedFiles, treeSelectedPath]);

  const handleSelectFileAndScroll = useCallback((path: string) => {
    cancelPendingScrollAlignment();
    setDisplayFile(path);
    setDisplayFileStaged(false);
    if (isTreeMode) {
      expandStackedFile(path);
      diffScrollRef.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    shouldPinAfterAlignRef.current = true;
    pendingScrollTargetRef.current = path;
    expandStackedFile(path);
    setScrollRequestNonce((nonce) => nonce + 1);
    scrollToFile(path);
  }, [cancelPendingScrollAlignment, expandStackedFile, isTreeMode, scrollToFile]);

  const handleSelectFile = useCallback((path: string) => {
    if (path === displayFile) return;
    setDisplayFileStaged(false);
    setDisplayFile(path);
  }, [displayFile, setDisplayFile, setDisplayFileStaged]);

  const currentPath = isTreeMode ? treeSelectedPath : displayFile;
  const toggleAndAdvance = useFileStepping({
    visible,
    rootRef,
    files: navigationFiles,
    currentIndex: currentPath ? navigationFiles.findIndex((file) => file.path === currentPath) : -1,
    onStep: (file) => handleSelectFileAndScroll(file.path),
    review: {
      path: (file) => file.path,
      isReviewed: (file) => reviewedPaths.has(file.path),
      toggle: (file, diff) => toggleReviewed(file.path, diff),
    },
  });

  return {
    treeSelectedFile, handleSelectFileAndScroll, getFileStaged, handleSelectFile,
    toggleReviewedAndAdvance: (path: string, diff: DiffData | null) => {
      const file = navigationFiles.find((entry) => entry.path === path);
      if (file) toggleAndAdvance(file, diff);
    },
  };
}

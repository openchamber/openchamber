import { useCallback, useEffect, useRef, useState } from "react";

import type { DiffFindAnchor, UseDiffFindResult } from "@/components/views/diffFind/useDiffFind";
import type { DiffFindReveal, DiffScope, FileEntry } from "@/components/views/diffView/types";
import type { DiffFindMatch, DiffFindSide } from "@/lib/diff/diffFind";

type FindLocation = { filePath: string; lineNumber: number; side: DiffFindSide };
type WordRequest = Omit<DiffFindAnchor, "filePath"> & { word: string };

type FindViewer = {
  setFindHighlights: (matches: readonly DiffFindMatch[], activeIndex: number) => void;
  scrollToLine: (target: Omit<FindLocation, "filePath"> & { align: "center" }) => boolean;
};

type FindSurface = {
  registerViewer: (key: string, viewer: FindViewer | null) => void;
  scrollToLocation: (target: FindLocation) => void;
  focusSearch: () => void;
};

type DiffViewFindOptions = {
  activeDiffScope: DiffScope;
  displayFile: string | null;
  setDisplayFile: (file: string | null) => void;
  setDisplayFileStaged: (staged: boolean) => void;
  expandStackedFile: (path: string) => void;
  changedFiles: readonly FileEntry[];
  scrollToFile: (path: string) => void;
  cancelScrollHold: () => void;
  isTreeMode: boolean;
  visible: boolean;
  findKeyOf?: (file: FileEntry) => string;
  diffFind?: UseDiffFindResult;
  surface?: FindSurface;
  onFullContextChange?: (path: string, full: boolean) => void;
};

const pathAsFindKey = (file: FileEntry) => file.path;

export function useDiffViewFind({
  activeDiffScope, displayFile, setDisplayFile, setDisplayFileStaged, expandStackedFile, changedFiles,
  scrollToFile, cancelScrollHold, isTreeMode, visible, findKeyOf = pathAsFindKey, diffFind, surface, onFullContextChange,
}: DiffViewFindOptions) {
  const [findReveal, setFindReveal] = useState<DiffFindReveal | null>(null);
  const [findFocusNonce, setFindFocusNonce] = useState(0);
  const revealLocation = useCallback(({ filePath }: { filePath: string }) => {
    const row = changedFiles.find((file) => {
      const key = findKeyOf(file);
      return filePath === key || (key.endsWith("/") && filePath.startsWith(key));
    });
    const rowPath = row ? findKeyOf(row) : filePath;
    if (isTreeMode && displayFile !== rowPath) {
      setDisplayFile(rowPath);
      setDisplayFileStaged(activeDiffScope === "staged");
    }
    cancelScrollHold();
    expandStackedFile(rowPath);
    scrollToFile(rowPath);
  }, [activeDiffScope, cancelScrollHold, changedFiles, displayFile, expandStackedFile, findKeyOf, isTreeMode, scrollToFile, setDisplayFile, setDisplayFileStaged]);

  const match = diffFind?.currentMatch;
  const matchIndex = diffFind?.currentIndex;
  const open = diffFind?.isOpen;
  const lastJump = useRef<string | null>(null);
  useEffect(() => {
    if (!visible || !open || !match) {
      lastJump.current = null;
      return;
    }
    const key = JSON.stringify([matchIndex, match.filePath, match.side, match.lineNumber, match.spanStart]);
    if (lastJump.current === key) return;
    lastJump.current = key;
    setFindReveal((previous) => ({ key: match.filePath, nonce: (previous?.nonce ?? 0) + 1 }));
    revealLocation(match);
    surface?.scrollToLocation(match);
  }, [match, matchIndex, open, revealLocation, surface, visible]);

  const handleFindWordRequest = (key: string, request: WordRequest) => {
    if (!visible || !diffFind) return;
    const { word, ...anchor } = request;
    diffFind.openWithQuery(word, { ...anchor, filePath: key });
    setFindFocusNonce((nonce) => nonce + 1);
    surface?.focusSearch();
  };

  return {
    handleFullContextChange: (path: string, full: boolean) => onFullContextChange?.(path, full),
    diffFind,
    findReveal,
    registerViewerRef: (key: string, viewer: FindViewer | null) => surface?.registerViewer(key, viewer),
    handleFindWordRequest,
    scrollToLocation: (target: FindLocation) => {
      if (!visible) return;
      revealLocation(target);
      surface?.scrollToLocation(target);
    },
    findFocusNonce,
  };
}

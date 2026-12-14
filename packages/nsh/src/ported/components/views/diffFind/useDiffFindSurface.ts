import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { DiffFindWordRequest, PierreDiffViewerHandle } from "@/components/views/PierreDiffViewer";
import type { UseDiffFindResult } from "@/components/views/diffFind/useDiffFind";
import type { DiffFindMatch, DiffFindSide } from "@/lib/diff/diffFind";

const SCROLL_WAIT_MS = 5000;

type DiffScrollTarget = { filePath: string; lineNumber: number; side: DiffFindSide };
type ScrollJob = {
  target: DiffScrollTarget;
  kind: "match" | "location";
  frame?: number;
};
type FindFocus = "surface" | "find-bar" | "surface-editor" | "other-editor" | "other-find-surface" | "outside" | "none";

type UseDiffFindSurfaceOptions = {
  find: Pick<UseDiffFindResult, "isOpen" | "matches" | "currentMatch" | "currentIndex" | "open" | "close" | "openWithQuery">;
  visible: boolean;
  reveal: (target: { filePath: string }, viewerMounted: boolean) => void;
  revealLocation?: (target: { filePath: string }) => void;
  scopeKey?: string;
};

function stopFrame(job: ScrollJob | null) {
  if (job?.frame === undefined) return;
  cancelAnimationFrame(job.frame);
  job.frame = undefined;
}

export function useDiffFindSurface(options: UseDiffFindSurfaceOptions) {
  const { find, visible, scopeKey = "" } = options;
  const { currentMatch, currentIndex, isOpen, matches } = find;
  const [focusNonce, setFocusNonce] = useState(0);
  const viewers = useRef(new Map<string, PierreDiffViewerHandle>());
  const pending = useRef<ScrollJob | null>(null);
  const lastJump = useRef<{ key: string; scope: string; match: DiffFindMatch } | null>(null);
  const latest = useRef(options);
  latest.current = options;

  const matchesByFile = useMemo(() => {
    const groups = new Map<string, DiffFindMatch[]>();
    for (const match of matches) {
      const group = groups.get(match.filePath);
      if (group) group.push(match);
      else groups.set(match.filePath, [match]);
    }
    return groups;
  }, [matches]);
  const grouped = useRef(matchesByFile);
  grouped.current = matchesByFile;

  const paint = useCallback((key: string, viewer: PierreDiffViewerHandle) => {
    const { find: state, visible: shown } = latest.current;
    const match = state.currentMatch;
    if (!shown || !state.isOpen || !match || match.filePath !== key) {
      viewer.setFindHighlights([], 0);
      return;
    }
    const list = grouped.current.get(key) ?? [];
    viewer.setFindHighlights(list, list.indexOf(match));
  }, []);

  const cancel = useCallback(() => {
    stopFrame(pending.current);
    pending.current = null;
  }, []);

  const schedule = useCallback((job: ScrollJob) => {
    stopFrame(job);
    const { filePath, lineNumber, side } = job.target;
    const viewer = viewers.current.get(filePath);
    if (!viewer) return;
    const deadline = performance.now() + SCROLL_WAIT_MS;
    const attempt = () => {
      job.frame = undefined;
      if (pending.current !== job || viewers.current.get(filePath) !== viewer) return;
      if (viewer.scrollToLine({ lineNumber, side, align: "center" }) || performance.now() >= deadline) {
        pending.current = null;
      } else job.frame = requestAnimationFrame(attempt);
    };
    job.frame = requestAnimationFrame(attempt);
  }, []);

  const start = useCallback((target: DiffScrollTarget, kind: ScrollJob["kind"]) => {
    cancel();
    const job = { target, kind };
    pending.current = job;
    schedule(job);
  }, [cancel, schedule]);

  useLayoutEffect(() => cancel, [cancel, scopeKey, visible]);

  const registerViewer = useCallback((key: string, viewer: PierreDiffViewerHandle | null) => {
    const job = pending.current;
    if (!viewer) {
      viewers.current.delete(key);
      if (job?.target.filePath === key) stopFrame(job);
      return;
    }
    viewers.current.set(key, viewer);
    paint(key, viewer);
    if (job?.target.filePath === key) schedule(job);
  }, [paint, schedule]);

  useLayoutEffect(() => {
    for (const [key, viewer] of viewers.current) paint(key, viewer);
  }, [currentMatch, isOpen, matchesByFile, paint, visible, scopeKey]);

  useLayoutEffect(() => {
    if (!isOpen || !currentMatch) {
      lastJump.current = null;
      if (pending.current?.kind === "match") cancel();
      return;
    }
    if (!visible) return;
    const { filePath, side, lineNumber, spanStart } = currentMatch;
    const key = JSON.stringify([currentIndex, filePath, side, lineNumber, spanStart]);
    const previous = lastJump.current;
    if (previous?.key === key && (previous.scope === scopeKey || previous.match === currentMatch)) return;
    lastJump.current = { key, scope: scopeKey, match: currentMatch };
    latest.current.reveal(currentMatch, viewers.current.has(filePath));
    start(currentMatch, "match");
  }, [cancel, currentIndex, currentMatch, isOpen, scopeKey, start, visible]);

  const claimFind = useCallback((focus: FindFocus, prevented = false) => {
    const { find: state, visible: shown } = latest.current;
    if (!shown || prevented || focus === "other-editor" || focus === "other-find-surface") return false;
    state.open();
    setFocusNonce((nonce) => nonce + 1);
    return true;
  }, []);

  const claimEscape = useCallback((focus: FindFocus, prevented = false, composing = false) => {
    const { find: state, visible: shown } = latest.current;
    if (!shown || !state.isOpen || prevented || composing) return false;
    if (focus !== "surface" && focus !== "find-bar" && focus !== "none") return false;
    state.close();
    return true;
  }, []);

  const openOnWord = useCallback((key: string, request: DiffFindWordRequest) => {
    const { word, side, lineNumber, spanStart } = request;
    latest.current.find.openWithQuery(word, { filePath: key, side, lineNumber, spanStart });
    setFocusNonce((nonce) => nonce + 1);
  }, []);

  const scrollToLocation = useCallback((target: DiffScrollTarget) => {
    const { reveal, revealLocation, visible: shown } = latest.current;
    if (!shown) return;
    if (revealLocation) revealLocation(target);
    else reveal(target, viewers.current.has(target.filePath));
    start(target, "location");
  }, [start]);

  return { registerViewer, openOnWord, scrollToLocation, focusNonce, claimFind, claimEscape };
}

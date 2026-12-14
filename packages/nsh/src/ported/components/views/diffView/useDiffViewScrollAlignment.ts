import React from "react";

export type DiffAlignmentScroller = {
  readOffset: () => number;
  scrollToOffset: (offset: number) => void;
  observe: (moved: () => void, readerInput: () => void) => () => void;
};

export interface DiffViewScrollAlignmentOptions {
  getFileSection: (path: string) => { contentTop: number } | null | undefined;
  diffScrollRef: React.RefObject<DiffAlignmentScroller | null>;
  pendingScrollTargetRef: React.RefObject<string | null>;
  shouldPinAfterAlignRef: React.RefObject<boolean>;
  setPinnedStackedTarget: (target: string | null) => void;
  pendingScrollFrameRef: React.RefObject<number | null>;
  scrollRequestNonce: number;
  requestContextKey: string;
  comparisonKey: string | null;
  visible: boolean;
  pinSelectedFileHeaderToTopOnNavigate: boolean;
}

const ALIGN_EPSILON_PX = 1;
const SETTLE_QUIET_MS = 10_000;
const SETTLE_MAX_MS = 20_000;

export function useDiffViewScrollAlignment({
  getFileSection, diffScrollRef, pendingScrollTargetRef, visible,
  shouldPinAfterAlignRef, setPinnedStackedTarget, pendingScrollFrameRef, pinSelectedFileHeaderToTopOnNavigate,
  scrollRequestNonce, requestContextKey, comparisonKey,
}: DiffViewScrollAlignmentOptions) {
  const current = React.useRef({ requestContextKey, comparisonKey });
  current.current = { requestContextKey, comparisonKey };
  const heldComparison = React.useRef<{ nonce: number; key: string | null } | null>(null);

  const scrollToFile = React.useCallback((path: string): boolean => {
    const section = getFileSection(path);
    const scroller = diffScrollRef.current;
    if (!section || !scroller) return false;
    if (Math.abs(section.contentTop - scroller.readOffset()) > ALIGN_EPSILON_PX) scroller.scrollToOffset(section.contentTop);
    return true;
  }, [diffScrollRef, getFileSection]);

  React.useEffect(() => {
    if (!visible || !pendingScrollTargetRef.current) return;
    const context = current.current.requestContextKey;
    if (heldComparison.current?.nonce !== scrollRequestNonce) {
      heldComparison.current = { nonce: scrollRequestNonce, key: current.current.comparisonKey };
    }
    const held = heldComparison.current;
    let root: DiffAlignmentScroller | null = null;
    let detach: (() => void) | undefined;
    let cancelled = false;
    let aligned = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;

    function cancelFrame() {
      if (pendingScrollFrameRef.current === null) return;
      cancelAnimationFrame(pendingScrollFrameRef.current);
      pendingScrollFrameRef.current = null;
    }

    function teardown() {
      if (cancelled) return;
      cancelled = true;
      cancelFrame();
      if (quiet !== undefined) clearTimeout(quiet);
      if (deadline !== undefined) clearTimeout(deadline);
      detach?.();
    }

    function finish() {
      if (cancelled) return;
      pendingScrollTargetRef.current = null;
      shouldPinAfterAlignRef.current = false;
      setPinnedStackedTarget(null);
      teardown();
    }

    function schedule() {
      if (cancelled) return;
      cancelFrame();
      pendingScrollFrameRef.current = requestAnimationFrame(align);
    }

    function attach() {
      const next = diffScrollRef.current;
      if (next === root) return;
      detach?.();
      root = next;
      detach = next?.observe(() => { if (aligned) schedule(); }, finish);
    }

    function align() {
      pendingScrollFrameRef.current = null;
      if (cancelled) return;
      const latest = current.current;
      held.key ??= latest.comparisonKey;
      const target = pendingScrollTargetRef.current;
      if (!target || latest.requestContextKey !== context || (latest.comparisonKey !== null && latest.comparisonKey !== held.key)) {
        finish();
        return;
      }
      attach();
      if (!scrollToFile(target)) {
        schedule();
        return;
      }
      if (!aligned) {
        aligned = true;
        if (pinSelectedFileHeaderToTopOnNavigate && shouldPinAfterAlignRef.current) setPinnedStackedTarget(target);
      }
      if (quiet !== undefined) clearTimeout(quiet);
      quiet = setTimeout(finish, SETTLE_QUIET_MS);
    }

    attach();
    deadline = setTimeout(finish, SETTLE_MAX_MS);
    schedule();
    return teardown;
  }, [
    diffScrollRef, pendingScrollFrameRef, pendingScrollTargetRef, pinSelectedFileHeaderToTopOnNavigate, scrollRequestNonce,
    scrollToFile, setPinnedStackedTarget, shouldPinAfterAlignRef, visible,
  ]);

  return { scrollToFile };
}

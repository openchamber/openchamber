import React from "react";
import type { ListRef, ScrollRef, ViewRef } from "nsh";

import type { TimelineRevealGate } from "@/components/chat/timelineRevealGate";

const TIMELINE_SETTLE_STABLE_FRAMES = 2;
const TIMELINE_SETTLE_CAP_MS = 300;

/**
 * What React reads from the scroll container's DOM node: `scrollHeight`, `clientHeight` and
 * `scrollTop`. NSH reports them only through events, so the transcript's owner keeps the latest
 * here from the list's `onScroll` (`contentSize.height`, `size.height`, `offset.y`),
 * `onContentSizeChange` and `onLayout`.
 */
export type TimelineScrollMetrics = {
  contentHeight: number;
  viewportHeight: number;
  offset: number;
};

/**
 * The timeline stays hidden while it opens, until the reveal gate's holders let go (or its cap
 * passes) and the content height has held for two frames, at most 300 ms, kept pinned to the end
 * unless the user released end pinning. React marks the timeline root with
 * `data-timeline-reveal="pending"` and CSS hides it; NSH has no attributes or CSS, so the owner
 * gets `onRevealPendingChange(true)` where React sets the attribute and `(false)` where it
 * removes it, and hides the timeline meanwhile.
 */
export const useTimelineReveal = ({
  timelineRootRef,
  scrollRef,
  scrollMetricsRef,
  revealGate,
  showingTranscript,
  endPinningReleased,
  onRevealPendingChange,
}: {
  timelineRootRef: React.RefObject<ViewRef | null>;
  scrollRef: React.RefObject<ListRef | ScrollRef | null>;
  scrollMetricsRef: React.RefObject<TimelineScrollMetrics | null>;
  revealGate: TimelineRevealGate;
  showingTranscript: boolean;
  endPinningReleased: boolean;
  onRevealPendingChange: (pending: boolean) => void;
}): void => {
  const endPinningReleasedRef = React.useRef(endPinningReleased);
  endPinningReleasedRef.current = endPinningReleased;
  // The latest callback, so a new function each render does not restart the reveal; React's
  // attribute writes have no identity to depend on either.
  const onRevealPendingChangeRef = React.useRef(onRevealPendingChange);
  onRevealPendingChangeRef.current = onRevealPendingChange;
  React.useLayoutEffect(() => {
    const root = timelineRootRef.current;
    if (!showingTranscript) {
      revealGate.reopen();
      return;
    }
    if (!root) return;
    onRevealPendingChangeRef.current(true);
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let frame: number | null = null;
    const reveal = () => {
      if (finished) return;
      finished = true;
      if (timer !== null) clearTimeout(timer);
      const startedAt = performance.now();
      let lastHeight = -1;
      let stableFrames = 0;
      const settle = () => {
        frame = null;
        const node = scrollRef.current;
        const metrics = scrollMetricsRef.current;
        let height = -1;
        if (node && metrics) {
          height = metrics.contentHeight;
          if (!endPinningReleasedRef.current) {
            const end = height - metrics.viewportHeight;
            // React writes scrollTop at once; NSH's offset arrives with the next onScroll, so a
            // frame before it may ask for the same end again, which moves nothing.
            if (end - metrics.offset > 1) node.scrollTo({ y: end, animated: false });
          }
        }
        stableFrames = height === lastHeight ? stableFrames + 1 : 0;
        lastHeight = height;
        if (stableFrames < TIMELINE_SETTLE_STABLE_FRAMES && performance.now() - startedAt < TIMELINE_SETTLE_CAP_MS) {
          frame = requestAnimationFrame(settle);
          return;
        }
        onRevealPendingChangeRef.current(false);
      };
      frame = requestAnimationFrame(settle);
    };
    queueMicrotask(() => {
      if (finished) return;
      revealGate.close();
      if (revealGate.holds === 0) {
        reveal();
        return;
      }
      revealGate.onEmpty = reveal;
      timer = setTimeout(reveal, revealGate.capMs);
    });
    return () => {
      finished = true;
      if (timer !== null) clearTimeout(timer);
      if (frame !== null) cancelAnimationFrame(frame);
      revealGate.onEmpty = null;
    };
  }, [revealGate, scrollMetricsRef, scrollRef, showingTranscript, timelineRootRef]);
};

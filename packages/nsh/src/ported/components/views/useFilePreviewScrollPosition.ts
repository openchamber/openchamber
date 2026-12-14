import { useCallback, useLayoutEffect, useRef, useState } from "react";

export type PreviewAnchor = { kind: "line" | "block"; index: number; offset: number };
type PreviewPosition = { top: number; left: number; anchor?: PreviewAnchor };

export type PreviewScroller = {
  readPosition: () => PreviewPosition;
  scrollTo: (top: number, left: number) => void;
  readAnchorTop: (anchor: PreviewAnchor) => number | null;
  holdAnchor?: (anchor: PreviewAnchor) => (() => void) | undefined;
};

const positions = new Map<string, PreviewPosition>();
const MAX_POSITIONS = 100;

export function useFilePreviewScrollPosition(positionKey: string | null) {
  const [scroller, setScroller] = useState<PreviewScroller | null>(null);
  const active = useRef<{ restore: () => void; remember: () => void; cancel: () => void } | null>(null);
  const restore = useCallback(() => {
    const current = active.current;
    if (!current) return;
    queueMicrotask(() => {
      if (active.current !== current) return;
      current.restore();
      current.remember();
    });
  }, []);
  const remember = useCallback(() => active.current?.remember(), []);
  const cancelRestoration = useCallback(() => active.current?.cancel(), []);

  useLayoutEffect(() => {
    if (!scroller || !positionKey) return;
    const target = positions.get(positionKey) ?? { top: 0, left: 0 };
    let pending = true;
    let steadyFrames = 0;
    let frame: number | undefined;
    const release = target.anchor ? scroller.holdAnchor?.(target.anchor) : undefined;
    const cancel = () => {
      if (!pending) return;
      pending = false;
      if (frame !== undefined) cancelAnimationFrame(frame);
      release?.();
    };
    const attempt = (inFrame = false) => {
      if (!pending) return;
      const anchorTop = target.anchor ? scroller.readAnchorTop(target.anchor) : null;
      const top = anchorTop !== null && target.anchor ? anchorTop - target.anchor.offset : target.top;
      const before = scroller.readPosition();
      const moved = Math.abs(before.top - top) >= 1 || Math.abs(before.left - target.left) >= 1;
      if (moved) scroller.scrollTo(top, target.left);
      const after = scroller.readPosition();
      if (target.anchor && anchorTop === null) return;
      if (Math.abs(after.top - top) >= 1 || Math.abs(after.left - target.left) >= 1) return;
      if (target.anchor?.kind === "block") {
        if (moved) steadyFrames = 0;
        else if (inFrame) steadyFrames += 1;
        if (steadyFrames < 2) {
          frame ??= requestAnimationFrame(() => {
            frame = undefined;
            attempt(true);
          });
          return;
        }
      }
      cancel();
    };
    const record = () => {
      if (pending) return;
      positions.delete(positionKey);
      positions.set(positionKey, scroller.readPosition());
      if (positions.size <= MAX_POSITIONS) return;
      const oldest = positions.keys().next().value;
      if (oldest !== undefined) positions.delete(oldest);
    };
    active.current = { restore: attempt, remember: record, cancel };
    attempt();
    return () => {
      active.current = null;
      cancel();
    };
  }, [positionKey, scroller]);

  return { setScroller, restore, remember, cancelRestoration };
}

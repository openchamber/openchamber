import { useEffect, useEffectEvent, useRef } from "react";

type TurnPosition = { turnId: string; contentTop: number };

export type ActiveTurnSnapshot = {
  viewportHeight: number;
  contentHeight: number;
  offsetY: number;
  turns: readonly TurnPosition[];
  layoutAnimating?: boolean;
};

export type ActiveTurnScrollSurface = {
  snapshot: () => ActiveTurnSnapshot | null;
};

const READ_LINE = 0.5;
const MIN_BOTTOM_ANCHOR = 48;
const RELATIVE_BOTTOM_ANCHOR = 0.1;

export function activeTurnAt({ offsetY, viewportHeight, contentHeight, turns }: ActiveTurnSnapshot): string | null {
  if (!turns.length) return null;
  const remaining = contentHeight - offsetY - viewportHeight;
  if (remaining <= Math.max(MIN_BOTTOM_ANCHOR, viewportHeight * RELATIVE_BOTTOM_ANCHOR)) {
    return turns[turns.length - 1].turnId;
  }
  const cutoff = offsetY + viewportHeight * READ_LINE;
  let first = 0;
  let last = turns.length - 1;
  let match = 0;
  while (first <= last) {
    const index = Math.floor((first + last) / 2);
    if (turns[index].contentTop <= cutoff) {
      match = index;
      first = index + 1;
    } else {
      last = index - 1;
    }
  }
  return turns[match].turnId;
}

export function useActiveTurnSpy(
  scrollSurface: ActiveTurnScrollSurface | null,
  onActiveTurnChange: ((turnId: string | null) => void) | undefined,
): void {
  const snapshot = scrollSurface?.snapshot();
  const frame = useRef<number | null>(null);
  const active = useRef<string | null>(null);
  const remeasure = useEffectEvent(() => {
    if (!snapshot || snapshot.layoutAnimating) return;
    const next = activeTurnAt(snapshot);
    if (!next || active.current === next) return;
    active.current = next;
    onActiveTurnChange?.(next);
  });

  useEffect(() => {
    active.current = null;
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [scrollSurface, onActiveTurnChange]);

  useEffect(() => {
    if (!snapshot || snapshot.layoutAnimating || !onActiveTurnChange || frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      remeasure();
    });
  }, [snapshot, scrollSurface, onActiveTurnChange]);
}

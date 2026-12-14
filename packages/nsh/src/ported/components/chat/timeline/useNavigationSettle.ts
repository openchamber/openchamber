import { useCallback, useLayoutEffect, useRef } from "react";

type NavigationScrollContainer = {
  readTop: () => number | null;
  scrollBy: (delta: number) => void;
  onRelease: (cancel: () => void) => () => void;
};

const STABLE_FRAMES = 30;
const MAX_FRAMES = 180;

export function useNavigationSettle(
  sessionKey: string,
  resolveScrollContainer: () => NavigationScrollContainer | null,
) {
  const cancelNavigationRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => cancelNavigationRef.current?.(), [sessionKey]);

  const settleNavigationTarget = useCallback((
    readTargetTop: () => number | null,
    desiredOffsetTop: number,
  ) => {
    cancelNavigationRef.current?.();
    const container = resolveScrollContainer();
    if (!container) return;

    let frames = 0;
    let stable = 0;
    let frame: number | undefined;
    let cancelled = false;
    let stopRelease: (() => void) | undefined;
    const cancel = () => {
      if (cancelled) return;
      cancelled = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      stopRelease?.();
      if (cancelNavigationRef.current === cancel) cancelNavigationRef.current = null;
    };

    const step = () => {
      if (cancelled) return;
      const targetTop = readTargetTop();
      const containerTop = container.readTop();
      if (targetTop !== null && containerTop !== null) {
        const delta = targetTop - containerTop - desiredOffsetTop;
        if (Math.abs(delta) > 0.5) {
          container.scrollBy(delta);
          stable = 0;
        } else {
          stable += 1;
        }
      }
      frames += 1;
      if (stable >= STABLE_FRAMES || frames >= MAX_FRAMES) {
        cancel();
      } else if (!cancelled) {
        frame = requestAnimationFrame(step);
      }
    };

    cancelNavigationRef.current = cancel;
    stopRelease = container.onRelease(cancel);
    if (cancelled) {
      stopRelease();
      return;
    }
    frame = requestAnimationFrame(step);
  }, [resolveScrollContainer]);

  return { cancelNavigationRef, settleNavigationTarget };
}

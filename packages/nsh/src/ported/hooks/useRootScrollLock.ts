import type { ScrollRef } from "nsh";

import { useCallback, useEffect } from "../../state/hooks/react";

type Offset = { x: number; y: number };
type ScrollTarget = Pick<ScrollRef, "scrollTo">;

export function resetRootScroll(target: ScrollTarget | null, offset: Offset): boolean {
  if (!target || (offset.x === 0 && offset.y === 0)) return false;
  target.scrollTo({ x: 0, y: 0, animated: false });
  return true;
}

export function isRootScrollTarget(target: ScrollTarget | null, root: ScrollTarget | null): boolean {
  return root !== null && target === root;
}

export function useRootScrollLock(ref: { current: ScrollRef | null }, readOffset: () => Offset) {
  useEffect(() => {
    resetRootScroll(ref.current, readOffset());
  }, [ref, readOffset]);
  return useCallback((target: ScrollRef | null, offset: Offset) => {
    if (isRootScrollTarget(target, ref.current)) resetRootScroll(ref.current, offset);
  }, [ref]);
}

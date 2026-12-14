import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { ViewRef } from "nsh";

type UpdateVisibility = (visible: boolean) => void;
type SubscribeToLayout = (invalidate: () => void) => () => void;

export function useIntersectionRows(
  scrollRef: RefObject<ViewRef | null>,
  enabled: boolean,
  overscan: number,
  subscribeToLayout?: SubscribeToLayout,
) {
  const rows = useRef(new Map<ViewRef, UpdateVisibility>());
  const invalidate = useRef<(() => void) | null>(null);
  const observeRow = useCallback((node: ViewRef, update: UpdateVisibility) => {
    rows.current.set(node, update);
    invalidate.current?.();
    return () => {
      if (rows.current.get(node) === update) rows.current.delete(node);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let pending = false;
    let dirty = false;
    let frame: number | undefined;
    const delivered = new WeakMap<ViewRef, { update: UpdateVisibility; visible: boolean }>();

    const schedule = () => {
      if (disposed) return;
      dirty = true;
      if (frame !== undefined || pending) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        dirty = false;
        pending = true;
        void measure().finally(() => {
          pending = false;
          if (dirty) schedule();
        });
      });
    };

    const measure = async () => {
      const root = scrollRef.current;
      if (!root || rows.current.size === 0) return;
      const viewport = await root.measure().catch(() => null);
      if (disposed || !viewport || viewport.bounds.size.height <= 0 || viewport.bounds.size.width <= 0) return;
      const top = viewport.pagePosition.y - overscan;
      const bottom = viewport.pagePosition.y + viewport.bounds.size.height + overscan;
      const left = viewport.pagePosition.x;
      const right = left + viewport.bounds.size.width;
      await Promise.all([...rows.current].map(async ([row, update]) => {
        const measured = await row.measure().catch(() => null);
        if (disposed || scrollRef.current !== root || rows.current.get(row) !== update || !measured) return;
        const { x, y } = measured.pagePosition;
        const { width, height } = measured.bounds.size;
        const visible = y <= bottom && y + height >= top && x <= right && x + width >= left;
        const previous = delivered.get(row);
        if (previous?.update === update && previous.visible === visible) return;
        delivered.set(row, { update, visible });
        update(visible);
      }));
    };

    invalidate.current = schedule;
    const unsubscribe = subscribeToLayout?.(schedule);
    schedule();
    return () => {
      disposed = true;
      invalidate.current = null;
      if (frame !== undefined) cancelAnimationFrame(frame);
      unsubscribe?.();
    };
  }, [enabled, overscan, scrollRef, subscribeToLayout]);

  return observeRow;
}

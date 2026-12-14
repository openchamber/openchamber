import type { ScrollRef, ViewRef } from "nsh";
import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

export function useRevealOnExpand(
  expanded: boolean,
  align: "start" | "end",
  scroller?: RefObject<ScrollRef | null>,
) {
  const ref = useRef<ViewRef | null>(null);
  useLayoutEffect(() => {
    if (!expanded) return;
    const frame = requestAnimationFrame(() => {
      const section = ref.current;
      if (!section) return;
      if (align === "start") section.reveal({ vertical: "start", animated: false });
      else scroller?.current?.scrollToEnd({ animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [align, expanded, scroller]);
  return ref;
}

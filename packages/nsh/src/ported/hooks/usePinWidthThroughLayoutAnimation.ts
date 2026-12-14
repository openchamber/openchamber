import type { ViewStyle } from "nsh";
import { useRef } from "react";

type WidthSibling = {
  side: "left" | "right";
  renderedWidth: number;
  targetWidth: number;
};

type WidthLayout = {
  animating: boolean;
  dragging: boolean;
  areaWidth: number;
  columnWidth: number | null;
  siblings: readonly WidthSibling[];
};

type Animation = {
  columnCap: number | null;
  dragged: boolean;
  pinned: boolean;
};

export function usePinWidthThroughLayoutAnimation(layout: WidthLayout): ViewStyle | undefined {
  const animation = useRef<Animation | null>(null);
  if (!layout.animating) {
    animation.current = null;
    return undefined;
  }

  const current = animation.current ??= {
    columnCap: layout.columnWidth !== null && layout.columnWidth < layout.areaWidth - 1 ? layout.columnWidth : null,
    dragged: false,
    pinned: false,
  };
  current.dragged ||= layout.dragging;
  if (current.dragged) return undefined;

  let leftGrowth = 0;
  let rightGrowth = 0;
  for (const sibling of layout.siblings) {
    const growth = sibling.targetWidth - sibling.renderedWidth;
    if (sibling.side === "left") leftGrowth += growth;
    else rightGrowth += growth;
  }

  const totalGrowth = leftGrowth + rightGrowth;
  const end = layout.areaWidth - totalGrowth;
  if (!current.pinned) {
    if (Math.abs(totalGrowth) < 1 || (current.columnCap !== null && end >= current.columnCap - 0.5)) return undefined;
    current.pinned = true;
  }

  const width = Math.round(Math.max(0, end));
  return leftGrowth !== 0 && rightGrowth === 0
    ? { width, right: 0, left: "auto" }
    : { width, left: 0, right: "auto" };
}

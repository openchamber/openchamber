import { keyboardFrame, windowSize } from "nsh";
import type { Bounds, Edges } from "nsh";

import type { TriggerKind } from "./triggers";
import { scaled, textLine } from "../root-size";

const WIDTH: Record<TriggerKind, number> = { mention: 560, command: 560, snippet: 420, skill: 420, emoji: 280 };
const PREFERRED_HEIGHT = 260;
const EDGE = 8;
const GAP = 6;
const FRAME = 10;
export const autocompleteRowHeight = () => scaled(12) + textLine(20);

export function autocompleteOverlay(anchor: Bounds, kind: TriggerKind, rows: number, safe: Edges) {
  const { width, height } = windowSize();
  const visibleBottom = height - Math.max(safe.bottom, keyboardFrame().height);
  const above = anchor.origin.y - safe.top - GAP - EDGE;
  const below = visibleBottom - anchor.origin.y - anchor.size.height - GAP - EDGE;
  const side = above >= PREFERRED_HEIGHT || above >= below ? "top" : "bottom";
  const fittedWidth = Math.max(0, Math.min(WIDTH[kind], width - safe.left - safe.right - EDGE * 2));
  const listHeight = Math.min(PREFERRED_HEIGHT, side === "top" ? above : below, rows * autocompleteRowHeight() + scaled(FRAME)) - scaled(FRAME);
  return listHeight > 0 && fittedWidth > 0 ? { anchor, width: fittedWidth, listHeight, side } as const : null;
}

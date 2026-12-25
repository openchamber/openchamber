import type { Point } from "nsh";

export type Box = { x: number; y: number; width: number; height: number };
export type HintPath = "held" | "toward" | "away";

const NEAR = 1;
const BUFFER = 0.5;

const inside = (at: Point, box: Box) => at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height;

export function hintPath(from: Point, at: Point, trigger: Box, hint: Box): HintPath {
  if (inside(at, hint)) return "held";
  const right = hint.x + hint.width / 2 > trigger.x + trigger.width / 2;
  const flip = (x: number) => (right ? x : -x);
  const triggerEdge = right ? trigger.x + trigger.width : -trigger.x;
  const hintEdge = right ? hint.x : -(hint.x + hint.width);
  const x = flip(at.x);
  const start = flip(from.x);

  const lower = hint.height > trigger.height ? trigger : hint;
  const beside = at.y >= lower.y && at.y <= lower.y + lower.height;
  if (beside && x >= triggerEdge - NEAR && x <= hintEdge + NEAR) return "held";

  const reach = hintEdge + BUFFER - (start - BUFFER);
  const share = reach > 0 ? (x - (start - BUFFER)) / reach : -1;
  if (share < 0 || share > 1) return "away";
  const top = from.y - BUFFER / 2 + (hint.y - from.y) * share;
  const bottom = from.y + BUFFER / 2 + (hint.y + hint.height - from.y) * share;
  return at.y >= top && at.y <= bottom ? "toward" : "away";
}

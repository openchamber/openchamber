import type { PageAnimationRun, PageElement } from "./dom";

const SIZES = ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "flexGrow", "flexShrink", "flexBasis"];

function resizes(run: PageAnimationRun): boolean {
  const { effect } = run;
  if (run.playState !== "running" || !effect || !Number.isFinite(Number(effect.getComputedTiming().endTime))) return false;
  const frames = effect.getKeyframes();
  return SIZES.some((name) => new Set(frames.map((frame) => frame[name]).filter((value) => value !== undefined)).size > 1);
}

export function sizeMoves(element: PageElement): PageAnimationRun[] {
  const runs: PageAnimationRun[] = [];
  for (let node: PageElement | null = element; node; node = node.parentNode) runs.push(...node.getAnimations().filter(resizes));
  return runs;
}

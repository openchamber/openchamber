import { effect, reduceMotion, untracked } from "nsh";
import type { LayoutAnimationAnimation, ViewRef } from "nsh";

type Bezier = [number, number, number, number];
type Size = number | `${number}%` | null;

export const STANDARD_EASING: Bezier = [0.4, 0, 0.2, 1];
export const PANEL_EASING: Bezier = [0.22, 1, 0.36, 1];

export function createSizeTransition(options: {
  size: () => Size;
  view: () => Pick<ViewRef, "animateLayout"> | null;
  duration: number;
  bezier?: Bezier;
  disabled?: () => boolean;
}): void {
  const animation: LayoutAnimationAnimation = { type: "bezier", duration: options.duration, bezier: options.bezier ?? STANDARD_EASING };
  const off = () => options.disabled?.() ?? false;
  let previous = untracked(options.size);
  effect(() => {
    const next = options.size();
    const moves = next !== previous && next !== null && previous !== null && !off() && !untracked(reduceMotion);
    previous = next;
    if (moves) options.view()?.animateLayout(animation);
  });
}

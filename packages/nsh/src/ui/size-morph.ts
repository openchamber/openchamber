import { effect, reduceMotion, signal, untracked } from "nsh";
import type { ViewRef } from "nsh";

const LAYOUT_MS = 200;

// A null size means the control is unmounted. Its first size is applied immediately.
export function createSizeMorph(size: () => number | null, view: () => ViewRef | undefined) {
  const displayed = signal(untracked(size));
  effect(() => {
    const next = size();
    const previous = untracked(displayed);
    if (next === previous) return;
    if (next !== null && previous !== null && !untracked(reduceMotion)) {
      view()?.animateLayout({ type: "spring", duration: LAYOUT_MS, springDamping: 1 });
    }
    displayed.set(next);
  });
  return displayed;
}

export function animateHeightOn(content: () => string, view: () => ViewRef | undefined): void {
  let shown = untracked(content);
  effect(() => {
    const next = content();
    if (next === shown) return;
    shown = next;
    untracked(view)?.animateLayout({ type: "spring", springDamping: 1, duration: 294 });
  });
}

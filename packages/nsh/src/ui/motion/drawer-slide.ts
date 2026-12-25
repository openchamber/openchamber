import { effect, reduceMotion, signal, untracked } from "nsh";
import type { ViewStyle } from "nsh";

const ENTER_DELAY_MS = 16;
const SLIDE_MS = 320;

export function createDrawerSlide(drawer: { open: () => boolean; edge: () => number; enabled: () => boolean }) {
  const visible = signal(untracked(drawer.open));
  const entered = signal(false);
  const started = signal(false);
  effect(() => {
    if (!drawer.enabled()) return;
    if (drawer.open()) {
      visible.set(true);
      let frame = 0;
      const timer = setTimeout(() => {
        entered.set(true);
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => started.set(true));
        });
      }, ENTER_DELAY_MS);
      return () => {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
      };
    }
    entered.set(false);
    started.set(false);
    const timer = setTimeout(() => visible.set(false), SLIDE_MS + 40);
    return () => clearTimeout(timer);
  });
  const style = (): ViewStyle => ({
    transform: [{ translateX: entered() ? 0 : drawer.edge() }],
    transitionProperty: reduceMotion() ? "none" : "transform",
    transitionDuration: SLIDE_MS,
    transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
  });
  return { visible, started, style };
}

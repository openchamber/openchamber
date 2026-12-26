import { cleanup, reduceMotion, signal } from "nsh";
import type { ViewStyle } from "nsh";

export const ENTER_DELAY_MS = 16;
export const ENTER_DURATION_MS = 200;
export const SHEET_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

export const moveBy = (property: string, duration: number, easing: ViewStyle["transitionTimingFunction"]): ViewStyle => ({
  transitionProperty: reduceMotion() ? "none" : property,
  transitionDuration: duration,
  transitionTimingFunction: easing,
});

export function createEntered(atOnce = false) {
  const entered = signal(atOnce);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  const cancel = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
  cleanup(cancel);
  const enter = (then?: () => void, delay = ENTER_DELAY_MS) => {
    cancel();
    timer = setTimeout(() => {
      entered.set(true);
      if (then) frame = requestAnimationFrame(() => { timer = setTimeout(then, ENTER_DURATION_MS); });
    }, delay);
  };
  const leave = () => {
    cancel();
    entered.set(false);
  };
  return { entered, enter, leave };
}

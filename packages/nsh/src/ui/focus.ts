import { effect, inputModality, signal } from "nsh";

export const FOCUS_FILL = "focus-visible:bg-linear-to-b focus-visible:from-interactive-hover focus-visible:to-interactive-hover";

export function createShownFocus() {
  const focused = signal(false);
  const shown = signal(false);
  effect(() => {
    if (!focused()) shown.set(false);
    else if (inputModality() !== "pointer") shown.set(true);
  });
  return { set: focused.set, shown };
}

import { batch, effect, reduceMotion, signal, untracked } from "nsh";

export function dialogGrowth(open: () => boolean, startsWhole = false) {
  const grown = signal(false);
  const atOnce = signal(startsWhole && untracked(open));
  let inPage = false;
  let frame = 0;
  effect(() => {
    if (!open()) {
      batch(() => { grown.set(false); atOnce.set(false); });
      inPage = false;
      return;
    }
    if (untracked(atOnce)) return () => cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (inPage) grown.set(true);
      else frame = requestAnimationFrame(() => grown.set(true));
    });
    return () => cancelAnimationFrame(frame);
  });
  return {
    entered: () => grown(),
    onLayout: () => { inPage = true; },
    atOnce,
    waits: () => atOnce() && !grown(),
    showWhole: () => {
      if (!untracked(atOnce) || untracked(grown)) return;
      grown.set(true);
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => atOnce.set(false)); });
    },
    growthClass: () => `${atOnce() ? "" : "transition-transform duration-150 ease-out motion-reduce:transition-none"} ${grown() || reduceMotion() ? "" : "scale-[0.98]"}`,
  };
}

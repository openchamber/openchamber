import { effect, reduceMotion, signal } from "nsh";

export function dialogGrowth(open: () => boolean) {
  const grown = signal(false);
  let inPage = false;
  effect(() => {
    if (!open()) {
      grown.set(false);
      inPage = false;
      return;
    }
    let frame = requestAnimationFrame(() => {
      if (inPage) grown.set(true);
      else frame = requestAnimationFrame(() => grown.set(true));
    });
    return () => cancelAnimationFrame(frame);
  });
  return {
    onLayout: () => { inPage = true; },
    growthClass: () => `transition-transform duration-150 ease-out motion-reduce:transition-none ${grown() || reduceMotion() ? "" : "scale-[0.98]"}`,
  };
}

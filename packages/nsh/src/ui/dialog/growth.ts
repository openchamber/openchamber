import { effect, reduceMotion, signal } from "nsh";

export function dialogGrowthClass(open: () => boolean): () => string {
  const grown = signal(false);
  effect(() => {
    if (!open()) {
      grown.set(false);
      return;
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => grown.set(true));
    });
    return () => cancelAnimationFrame(frame);
  });
  return () => `transition-transform duration-150 ease-out motion-reduce:transition-none ${grown() || reduceMotion() ? "" : "scale-[0.98]"}`;
}

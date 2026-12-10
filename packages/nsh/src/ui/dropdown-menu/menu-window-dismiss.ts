import { effect, lifecycle, untracked } from "nsh";

export function useMenuWindowDismiss(open: () => boolean, close: () => void) {
  let was = untracked(lifecycle);
  effect(() => {
    const now = lifecycle();
    const left = was === "active" && now !== "active";
    was = now;
    if (left && untracked(open)) close();
  });
}

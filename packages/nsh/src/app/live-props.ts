import { computed, untracked } from "nsh";

export function liveProps<T extends object>(read: () => T): T {
  const live = { ...untracked(read) };
  // SAFETY: live is a copy of a T, so its own keys are keys of T.
  for (const key of Object.keys(live) as (keyof T)[]) {
    const value = computed(() => read()[key]);
    Object.defineProperty(live, key, { get: value, enumerable: true });
  }
  return live;
}

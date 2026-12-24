import { computed, untracked } from "nsh";

export function liveProps<T extends object>(read: () => T): T {
  const live = { ...untracked(read) };
  // SAFETY: live is a copy of a T, so its own keys are keys of T.
  for (const key of Object.keys(live) as (keyof T)[]) {
    const value = computed(() => read()[key]);
    Object.defineProperty(live, key, { configurable: true, enumerable: true, get: value });
  }
  return live;
}

export function liveGroup<T extends object>(read: () => T | undefined): () => T | undefined {
  let last: T;
  let live: T | undefined;
  const newest = () => {
    last = read() ?? last;
    return last;
  };
  return () => {
    const first = read();
    if (live || !first) return live;
    last = first;
    const group = { ...first };
    for (const key in first) {
      Object.defineProperty(group, key, { configurable: true, enumerable: true, get: () => newest()[key] });
    }
    live = group;
    return live;
  };
}

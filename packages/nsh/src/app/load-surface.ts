import { effect, signal, untracked } from "nsh";

/** Start a deferred screen when its owner needs it, and keep the resolved module. */
export function loadSurface<T>(needed: () => boolean, load: () => Promise<T>) {
  const loaded = signal<T | null>(null);
  effect(() => {
    if (!needed() || untracked(loaded)) return;
    let active = true;
    void load().then((module) => {
      if (active) loaded.set(module);
    }, (error: unknown) => {
      if (active) console.error("Could not load app surface", error);
    });
    return () => { active = false; };
  });
  return loaded;
}

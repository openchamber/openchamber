import { effect, signal, untracked } from "nsh";

import { importWithChunkRecovery } from "@/lib/chunkLoadRecovery";

/** Start a deferred screen when its owner needs it, and keep the resolved module. */
export function loadSurface<T>(needed: () => boolean, load: () => Promise<T>, onFailure?: () => void) {
  const loaded = signal<T | null>(null);
  effect(() => {
    if (!needed() || untracked(loaded)) return;
    let active = true;
    void importWithChunkRecovery(load).then((module) => {
      if (active) loaded.set(module);
    }, (error: unknown) => {
      console.error("Could not load app surface", error);
      if (active) onFailure?.();
    });
    return () => { active = false; };
  });
  return loaded;
}

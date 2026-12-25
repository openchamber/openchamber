import { effect, signal, untracked } from "nsh";

import { importWithChunkRecovery } from "@/lib/chunkLoadRecovery";

const CODE_NOT_LOADED = /: HTTP \d{3}|Failed to fetch|Load failed|NetworkError|could not load chunk|WebAssembly|CompileError/i;

async function asImport<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (!CODE_NOT_LOADED.test(String(error))) throw error;
    throw new Error("Failed to fetch dynamically imported module", { cause: error });
  }
}

/** Start a deferred screen when its owner needs it, and keep the resolved module. */
export function loadSurface<T>(needed: () => boolean, load: () => Promise<T>, onFailure?: () => void) {
  const loaded = signal<T | null>(null);
  effect(() => {
    if (!needed() || untracked(loaded)) return;
    let active = true;
    void importWithChunkRecovery(() => asImport(load)).then((module) => {
      if (active) loaded.set(module);
    }, (error: unknown) => {
      console.error("Could not load app surface", error);
      if (active) onFailure?.();
    });
    return () => { active = false; };
  });
  return loaded;
}

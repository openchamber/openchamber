import type { StateCreator, StoreMutatorIdentifier } from "zustand/vanilla";
import { createJSONStorage, persist as zustandPersist, type PersistOptions } from "zustand-vendor/middleware";

import { localStorage } from "./storage";

export * from "zustand-vendor/middleware";

export const persist: typeof zustandPersist = <
  T,
  Mps extends [StoreMutatorIdentifier, unknown][] = [],
  Mcs extends [StoreMutatorIdentifier, unknown][] = [],
  U = T,
>(
  initializer: StateCreator<T, [...Mps, ["zustand/persist", unknown]], Mcs>,
  options: PersistOptions<T, U>,
) => zustandPersist(initializer, { ...options, storage: options.storage ?? createJSONStorage<U>(() => localStorage) });

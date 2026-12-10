import { Storage as NativeStorage } from "nsh";

export type SyncStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
  key(index: number): string | null;
  readonly length: number;
};

export type MirrorState = { durable: true } | { durable: false; reason: unknown };

function memoryStorage(entries: Map<string, string>, write?: { set(key: string, value: string): void; remove(key: string): void; clear(): void }): SyncStorage {
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      const text = String(value);
      if (entries.get(key) === text) return;
      entries.set(key, text);
      write?.set(key, text);
    },
    removeItem: (key) => {
      if (!entries.delete(key)) return;
      write?.remove(key);
    },
    clear: () => {
      entries.clear();
      write?.clear();
    },
    key: (index) => [...entries.keys()][index] ?? null,
    get length() {
      return entries.size;
    },
  };
}

const entries = new Map<string, string>();

const report = (reason: Error) => console.error("Failed to persist storage value", reason);

/** The app's storage as packages/ui reads it: synchronous, over a copy of NSH's storage that writes through. The copy is filled by `storageReady`, which the app's entry awaits (src/host/install.ts) before packages/ui modules run. This module itself awaits nothing: packages/ui's modules import each other in cycles, and QuickJS never finishes evaluating a cycle that contains a module waiting on a top-level await, with no error. */
export const localStorage: SyncStorage = memoryStorage(entries, {
  set: (key, value) => void NativeStorage.setItem(key, value).catch(report),
  remove: (key) => void NativeStorage.removeItem(key).catch(report),
  clear: () => void NativeStorage.clear().catch(report),
});

let state: MirrorState = { durable: true };

/** Whether writes reach NSH's storage: false when reading it failed, so the copy holds only this run's values. */
export const localStorageState = (): MirrorState => state;

async function loadMirror(): Promise<void> {
  try {
    for (const key of await NativeStorage.keys()) {
      if (entries.has(key)) continue;
      const value = await NativeStorage.getItem(key);
      if (value !== null) entries.set(key, value);
    }
  } catch (reason) {
    state = { durable: false, reason };
  }
}

export const storageReady: Promise<void> = loadMirror();

export const sessionStorage: SyncStorage = memoryStorage(new Map());

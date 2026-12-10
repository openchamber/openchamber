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

async function loadMirror(): Promise<{ storage: SyncStorage; state: MirrorState }> {
  const entries = new Map<string, string>();
  try {
    for (const key of await NativeStorage.keys()) {
      const value = await NativeStorage.getItem(key);
      if (value !== null) entries.set(key, value);
    }
  } catch (reason) {
    return { storage: memoryStorage(entries), state: { durable: false, reason } };
  }
  const report = (reason: Error) => console.error("Failed to persist storage value", reason);
  return {
    storage: memoryStorage(entries, {
      set: (key, value) => void NativeStorage.setItem(key, value).catch(report),
      remove: (key) => void NativeStorage.removeItem(key).catch(report),
      clear: () => void NativeStorage.clear().catch(report),
    }),
    state: { durable: true },
  };
}

const mirror = await loadMirror();

export const localStorage: SyncStorage = mirror.storage;

export const localStorageState: MirrorState = mirror.state;

export const sessionStorage: SyncStorage = memoryStorage(new Map());

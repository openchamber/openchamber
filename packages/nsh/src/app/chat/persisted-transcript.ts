import { Data } from "openchamber-native";
import { z } from "zod";

import { getRuntimeKey } from "@/lib/runtime-switch";

const STORE = "transcripts";
const SAVED_AT = "savedAt";
const MAX_TAILS = 30;
const recordSchema = z.object({ bytes: z.instanceof(Uint8Array) });

let opening: Promise<IDBDatabase | null> | undefined;

function openCache(): Promise<IDBDatabase | null> {
  return opening ??= new Promise((resolve) => {
    if (!globalThis.indexedDB) return resolve(null);
    const request = globalThis.indexedDB.open("openchamber-nsh-transcripts", 1);
    request.onupgradeneeded = () => {
      request.result?.createObjectStore(STORE, { keyPath: "key" }).createIndex(SAVED_AT, SAVED_AT);
    };
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

const keyOf = (sessionId: string) => `${getRuntimeKey()}\n${sessionId}`;

function read(database: IDBDatabase, key: string): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const request = database.transaction(STORE).objectStore(STORE).get(key);
    request.onsuccess = () => {
      resolve(recordSchema.safeParse(request.result).data?.bytes ?? null);
    };
    request.onerror = () => resolve(null);
  });
}

async function write(key: string, bytes: Uint8Array | null): Promise<void> {
  const store = (await openCache())?.transaction(STORE, "readwrite").objectStore(STORE);
  if (!store) return;
  if (!bytes) {
    store.delete(key);
    return;
  }
  store.put({ key, bytes, savedAt: Date.now() });
  const count = store.count();
  count.onsuccess = () => {
    let excess = (count.result ?? 0) - MAX_TAILS;
    if (excess <= 0) return;
    const oldest = store.index(SAVED_AT).openKeyCursor();
    oldest.onsuccess = () => {
      const cursor = oldest.result;
      if (!cursor || excess <= 0) return;
      store.delete(cursor.primaryKey);
      excess -= 1;
      cursor.continue();
    };
  };
}
export const persistedTranscript = {
  async seed(sessionId: string, isShown: () => boolean): Promise<boolean> {
    const key = keyOf(sessionId);
    try {
      const database = await openCache();
      const bytes = database && await read(database, key);
      if (bytes && isShown() && key === keyOf(sessionId)) await Data.seedCachedHistory(sessionId, bytes);
      return bytes !== null;
    } catch (error) {
      console.warn("[history] The saved transcript is unavailable:", error);
      return false;
    }
  },
  shown(sessionId: string): void {
    Data.cachedHistoryShown(sessionId);
  },
  async save(sessionId: string): Promise<void> {
    const key = keyOf(sessionId);
    try {
      const { settled, bytes } = await Data.cacheableHistory(sessionId);
      if (settled) await write(key, bytes ?? null);
    } catch (error) {
      console.warn("[history] The saved transcript is unavailable:", error);
    }
  },
  forget(sessionId: string): void {
    void write(keyOf(sessionId), null).catch((error) => console.warn("[history] The saved transcript is unavailable:", error));
  },
};

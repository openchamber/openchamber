import { platform } from "nsh";

import { localStorage as mirror, type SyncStorage } from "../state/storage";

function browserRecords(): SyncStorage | null {
  try {
    const storage = globalThis.navigator?.locks ? globalThis.localStorage : globalThis.sessionStorage;
    return {
      getItem: (key) => storage.getItem(key),
      setItem: (key, value) => {
        try {
          storage.setItem(key, value);
        } catch (error) {
          console.warn("[composer] this send cannot be recovered after a reload", error);
        }
      },
      removeItem: (key) => storage.removeItem(key),
      clear: () => storage.clear(),
      key: (index) => storage.key(index),
      get length() {
        return storage.length;
      },
    };
  } catch {
    return null;
  }
}

if (platform.os !== "web") {
  globalThis.__OPENCHAMBER_HOST_SEND_RECORDS__ = { storage: mirror, persistent: true };
} else {
  const storage = browserRecords();
  if (storage) globalThis.__OPENCHAMBER_HOST_SEND_RECORDS__ = { storage, persistent: Boolean(globalThis.navigator?.locks) };
}

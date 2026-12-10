import { localStorage, sessionStorage, storageReady, type SyncStorage } from "../state/storage";

await storageReady;

for (const [name, storage] of [["localStorage", localStorage], ["sessionStorage", sessionStorage]] as const) {
  if (!(name in globalThis)) Object.defineProperty(globalThis, name, { value: storage, writable: true, configurable: true });
}

declare global {
  var localStorage: SyncStorage;
  var sessionStorage: SyncStorage;
}

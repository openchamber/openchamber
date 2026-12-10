import { localStorage, sessionStorage, storageReady, type SyncStorage } from "../state/storage";

// The app's entry imports this install before any packages/ui module, so packages/ui reads the stored values from its first line. The wait lives here, in a module packages/ui never imports, because a top-level await inside packages/ui's import cycles never finishes in QuickJS.
await storageReady;

for (const [name, storage] of [["localStorage", localStorage], ["sessionStorage", sessionStorage]] as const) {
  if (!(name in globalThis)) Object.defineProperty(globalThis, name, { value: storage, writable: true, configurable: true });
}

declare global {
  var localStorage: SyncStorage;
  var sessionStorage: SyncStorage;
}

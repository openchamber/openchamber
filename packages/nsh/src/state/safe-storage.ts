import { localStorage, sessionStorage, storageReady } from "./storage";

await storageReady;

Object.assign(globalThis, { __OPENCHAMBER_HOST_STORAGE__: { localStorage, sessionStorage } });

export * from "@ui/stores/utils/safeStorage";

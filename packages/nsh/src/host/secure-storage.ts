import { SecureStore } from "openchamber-native";

import { CapacitorException, ExceptionCode } from "./capacitor/core";

export const KeychainAccess = {
  whenUnlocked: 0,
  whenUnlockedThisDeviceOnly: 1,
  afterFirstUnlock: 2,
  afterFirstUnlockThisDeviceOnly: 3,
  whenPasscodeSetThisDeviceOnly: 4,
} as const;

export type KeychainAccess = (typeof KeychainAccess)[keyof typeof KeychainAccess];

export const StorageErrorType = {
  missingKey: "missingKey",
  invalidData: "invalidData",
  osError: "osError",
  unknownError: "unknownError",
} as const;

export type OsErrorReason = "locked" | "denied" | "failed";

export class StorageError extends CapacitorException<{ reason: OsErrorReason; status?: number } | undefined> {}

export const SECURE_STORAGE_UNAVAILABLE = "SecureStorage is not available in the NSH app: this platform has no OS secret store in this build";

const NativeCode = {
  locked: "ERR_SECRET_STORE_LOCKED",
  denied: "ERR_SECRET_STORE_DENIED",
  unavailable: "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM",
  invalid: "ERR_SECRET_STORE_INVALID",
  corrupt: "ERR_SECRET_STORE_CORRUPT",
  failed: "ERR_SECRET_STORE_FAILED",
} as const;

type NativeError = { message?: unknown; code?: unknown; status?: unknown };

const asNativeError = (error: unknown): NativeError => (typeof error === "object" && error !== null ? error : {});

function storageError(error: unknown, method: string): StorageError {
  const { message, code, status } = asNativeError(error);
  const text = typeof message === "string" && message ? message : String(error);
  const statusOf = typeof status === "number" ? { status } : {};
  switch (code) {
    case NativeCode.unavailable:
      return new StorageError(`${SECURE_STORAGE_UNAVAILABLE} (${method})`, ExceptionCode.Unavailable);
    case NativeCode.locked:
      return new StorageError(text, StorageErrorType.osError, { reason: "locked" });
    case NativeCode.denied:
      return new StorageError(text, StorageErrorType.osError, { reason: "denied" });
    case NativeCode.failed:
      return new StorageError(text, StorageErrorType.osError, { reason: "failed", ...statusOf });
    case NativeCode.invalid:
    case NativeCode.corrupt:
      return new StorageError(text, StorageErrorType.invalidData);
    default:
      return new StorageError(text, StorageErrorType.unknownError);
  }
}

type NativeStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, access: number): Promise<void>;
  remove(key: string): Promise<boolean>;
  keys(): Promise<string[]>;
  backend(): Promise<string>;
};

async function native<T>(method: string, call: (store: NativeStore) => Promise<T>): Promise<T> {
  try {
    return await call(SecureStore);
  } catch (error) {
    throw storageError(error, method);
  }
}

const noSync = (sync: boolean | undefined, method: string): void => {
  if (sync === true) {
    throw new StorageError(`SecureStorage.${method}: synchronized (iCloud Keychain) items are not offered in the NSH app`, StorageErrorType.osError, { reason: "denied" });
  }
};

const missingKey = (): never => {
  throw new StorageError("No key provided", StorageErrorType.missingKey);
};

const isoDate = /^"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2}).(\d{3})Z"$/u;

function parseIsoDate(text: string): Date | null {
  const match = isoDate.exec(text);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, millis] = match.map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second, millis));
}

type DataType = string | number | boolean | Record<string, unknown> | unknown[] | Date | null;

type SetOptions = { prefixedKey: string; data: string; sync: boolean; access: number };
type KeyOptions = { prefixedKey: string; sync: boolean };
type PrefixOptions = { prefix: string; sync?: boolean };

let prefix = "capacitor-storage_";
let defaultAccess: number = KeychainAccess.whenUnlocked;

async function internalGetItem({ prefixedKey, sync }: KeyOptions): Promise<{ data: string | null }> {
  noSync(sync, "internalGetItem");
  return { data: await native("internalGetItem", (store) => store.get(prefixedKey)) };
}

async function internalSetItem({ prefixedKey, data, sync, access }: SetOptions): Promise<void> {
  noSync(sync, "internalSetItem");
  if (typeof data !== "string") throw new StorageError("SecureStorage keeps text only", StorageErrorType.invalidData);
  await native("internalSetItem", (store) => store.set(prefixedKey, data, access));
}

async function internalRemoveItem({ prefixedKey, sync }: KeyOptions): Promise<{ success: boolean }> {
  noSync(sync, "internalRemoveItem");
  return { success: await native("internalRemoveItem", (store) => store.remove(prefixedKey)) };
}

async function getPrefixedKeys({ prefix: keyPrefix, sync }: PrefixOptions): Promise<{ keys: string[] }> {
  noSync(sync, "getPrefixedKeys");
  const keys = await native("getPrefixedKeys", (store) => store.keys());
  return { keys: keys.filter((key) => key.startsWith(keyPrefix)) };
}

async function clearItemsWithPrefix({ prefix: keyPrefix, sync }: PrefixOptions): Promise<void> {
  const { keys } = await getPrefixedKeys({ prefix: keyPrefix, sync });
  const results = await Promise.allSettled(keys.map((key) => internalRemoveItem({ prefixedKey: key, sync: false })));
  const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failed) throw failed.reason;
}

export const SecureStorage = {
  async get(key: string, convertDate = true, sync?: boolean): Promise<DataType> {
    if (!key) return missingKey();
    const { data } = await internalGetItem({ prefixedKey: prefix + key, sync: sync ?? false });
    if (data === null) return null;
    if (convertDate) {
      const date = parseIsoDate(data);
      if (date) return date;
    }
    try {
      // SAFETY: the value is JSON this API wrote; the package returns it as DataType the same way.
      return JSON.parse(data) as DataType;
    } catch {
      throw new StorageError("Invalid data", StorageErrorType.invalidData);
    }
  },
  async getItem(key: string): Promise<string | null> {
    if (!key) return null;
    return (await internalGetItem({ prefixedKey: prefix + key, sync: false })).data;
  },
  async set(key: string, data: DataType, convertDate = true, sync?: boolean, access?: number): Promise<void> {
    if (!key) return missingKey();
    const value = convertDate && data instanceof Date ? data.toISOString() : data;
    await internalSetItem({ prefixedKey: prefix + key, data: JSON.stringify(value), sync: sync ?? false, access: access ?? defaultAccess });
  },
  async setItem(key: string, value: string): Promise<void> {
    if (!key) return missingKey();
    await internalSetItem({ prefixedKey: prefix + key, data: value, sync: false, access: defaultAccess });
  },
  async remove(key: string, sync?: boolean): Promise<boolean> {
    if (!key) return missingKey();
    return (await internalRemoveItem({ prefixedKey: prefix + key, sync: sync ?? false })).success;
  },
  async removeItem(key: string): Promise<void> {
    if (!key) return missingKey();
    await internalRemoveItem({ prefixedKey: prefix + key, sync: false });
  },
  async keys(sync?: boolean): Promise<string[]> {
    const { keys } = await getPrefixedKeys({ prefix, sync: sync ?? false });
    return keys.map((key) => key.slice(prefix.length));
  },
  async clear(sync?: boolean): Promise<void> {
    await clearItemsWithPrefix({ prefix, sync: sync ?? false });
  },
  async setKeyPrefix(keyPrefix: string): Promise<void> {
    prefix = keyPrefix;
  },
  async getKeyPrefix(): Promise<string> {
    return prefix;
  },
  async setSynchronize(sync: boolean): Promise<void> {
    noSync(sync, "setSynchronize");
  },
  async getSynchronize(): Promise<boolean> {
    return false;
  },
  async setDefaultKeychainAccess(access: number): Promise<void> {
    defaultAccess = access;
  },
  async getBackend(): Promise<string> {
    return native("getBackend", (store) => store.backend());
  },
  async setSynchronizeKeychain({ sync }: { sync: boolean }): Promise<void> {
    noSync(sync, "setSynchronizeKeychain");
  },
  internalGetItem,
  internalSetItem,
  internalRemoveItem,
  getPrefixedKeys,
  clearItemsWithPrefix,
  internalGetPrefixedKeys: getPrefixedKeys,
  internalClearItemsWithPrefix: clearItemsWithPrefix,
};

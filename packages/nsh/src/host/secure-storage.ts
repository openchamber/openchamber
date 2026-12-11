import { CapacitorException, ExceptionCode } from "./capacitor/core";

export const KeychainAccess = {
  whenUnlocked: 0,
  whenUnlockedThisDeviceOnly: 1,
  afterFirstUnlock: 2,
  afterFirstUnlockThisDeviceOnly: 3,
  whenPasscodeSetThisDeviceOnly: 4,
} as const;

export const StorageErrorType = {
  missingKey: "missingKey",
  invalidData: "invalidData",
  osError: "osError",
  unknownError: "unknownError",
} as const;

export class StorageError extends CapacitorException {}

export const SECURE_STORAGE_UNAVAILABLE = "SecureStorage is not available in the NSH app: it has no OS keychain";

type Rejecting = (...args: readonly unknown[]) => Promise<never>;

const unavailable = (method: string): Rejecting => () =>
  Promise.reject(new StorageError(`${SECURE_STORAGE_UNAVAILABLE} (${method})`, ExceptionCode.Unavailable));

export const SecureStorage = {
  get: unavailable("get"),
  getItem: unavailable("getItem"),
  set: unavailable("set"),
  setItem: unavailable("setItem"),
  remove: unavailable("remove"),
  removeItem: unavailable("removeItem"),
  keys: unavailable("keys"),
  clear: unavailable("clear"),
  setKeyPrefix: unavailable("setKeyPrefix"),
  getKeyPrefix: unavailable("getKeyPrefix"),
  setSynchronize: unavailable("setSynchronize"),
  getSynchronize: unavailable("getSynchronize"),
  setDefaultKeychainAccess: unavailable("setDefaultKeychainAccess"),
  internalGetItem: unavailable("internalGetItem"),
  internalSetItem: unavailable("internalSetItem"),
  internalRemoveItem: unavailable("internalRemoveItem"),
  internalClearItemsWithPrefix: unavailable("internalClearItemsWithPrefix"),
  internalGetPrefixedKeys: unavailable("internalGetPrefixedKeys"),
};

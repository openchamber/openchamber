// packages/ui keeps mobile connection tokens, request headers and the phone account in
// the OS keychain through @aparajita/capacitor-secure-storage (apps/mobileSecureStorage.ts,
// lib/account/phoneAccount.ts). nsh.json aliases the package here.
//
// The port has no keychain: NSH 0.9.0 exposes none to JS, and neither ext/openchamber-native
// nor the desktop shell offers a secret store. So every method rejects with code
// UNAVAILABLE, as the plugin does where it has no native side. There is deliberately no
// fallback to Storage or localStorage: a token there would sit in plain text.
//
// What the callers then do: a failed write returns false (writeSecureToken) or throws
// MobileHeaderStorageError (headers), so nothing is reported as saved; the phone account
// read rejects (withDeadline) instead of reading as an empty account; a failed token read
// is folded into "no token" by packages/ui's boundedSecure, which its callers treat as a
// saved connection they cannot use ("no-candidate", "unreachable"), not as one never paired.
//
// A real keychain needs native work: an openchamber-native ext function per operation
// (get, set, remove, keys, clear) over the platform store (Keychain Services on iOS and
// macOS with kSecAttrAccessibleWhenUnlocked, Android Keystore-backed encrypted storage,
// Windows Credential Manager, the Secret Service on Linux), then this file maps the
// internal* methods onto it.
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

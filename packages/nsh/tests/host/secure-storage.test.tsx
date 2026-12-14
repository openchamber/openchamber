import { expect, open, test } from "nsh/test";

// openchamber-native's SecureStore is stubbed with a map, so no test touches the machine's
// keychain. A stub throws what the native module rejects with: an Error with its code.
const nativeError = (code: string, fields: Record<string, unknown> = {}) =>
  Object.assign(new Error(`stub ${code}`), { code, ...fields });

test("SecureStorage keeps values in the native store under the key prefix and keeps each failure's kind", async () => {
  const store = new Map<string, string>([["openchamber.mobile.token.y", "foreign"]]);
  const sets: Array<{ key: string; access: number }> = [];
  const app = await open("./secure-storage-app.tsx", {
    modules: {
      "openchamber-native": {
        "SecureStore.get": (key: string) => {
          if (key.endsWith("locked")) throw nativeError("ERR_SECRET_STORE_LOCKED");
          if (key.endsWith("unsupported")) throw nativeError("ERR_FEATURE_UNAVAILABLE_ON_PLATFORM");
          if (key.endsWith("corrupt")) throw nativeError("ERR_SECRET_STORE_CORRUPT");
          return store.get(key) ?? null;
        },
        "SecureStore.set": (key: string, value: string, access: number) => {
          if (key.endsWith("denied")) throw nativeError("ERR_SECRET_STORE_DENIED");
          sets.push({ key, access });
          store.set(key, value);
          return null;
        },
        "SecureStore.remove": (key: string) => {
          if (key.endsWith("stuck")) throw nativeError("ERR_SECRET_STORE_FAILED", { status: -25299 });
          return store.delete(key);
        },
        "SecureStore.keys": () => [...store.keys()].sort(),
        "SecureStore.backend": () => "keychain-login",
      },
    },
  });
  await app.waitUntil(() => app.storage().done === "yes");
  const results = app.storage();

  expect(results.roundTrip).toBe('{"name":"A"}');
  expect(results.date).toBe("2026-01-02T03:04:05.006Z");
  expect(results.item).toBe("true");
  expect(results.missing).toBe("null");
  expect(results.internal).toBe("t1 true false");
  expect(results.keys).toBe("profile,token,when");
  expect(results.backend).toBe("keychain-login");

  expect(results.locked).toBe("osError locked");
  expect(results.denied).toBe("osError denied");
  expect(results.unsupported).toBe("UNAVAILABLE");
  expect(results.corrupt).toBe("invalidData");
  expect(results.sync).toBe("osError denied");
  expect(results.missingKey).toBe("missingKey");
  // clear() tries every prefixed key, rejects with the one that failed, and leaves other prefixes alone.
  expect(results.clear).toBe("osError failed -25299 | stuck");
  expect([...store.keys()].sort()).toEqual(["capacitor-storage_stuck", "openchamber.mobile.token.y"]);

  expect(sets.some((set) => set.key === "capacitor-storage_synced")).toBe(false);
  expect(sets.find((set) => set.key === "capacitor-storage_token")?.access).toBe(0);
  expect(store.size).toBe(2);
  for (const value of Object.values(results)) {
    expect(String(value)).not.toContain("secret-token");
  }
});

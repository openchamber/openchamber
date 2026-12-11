import "../../src/host/install";

import { expect, test } from "nsh/test";

import { SecureStorage } from "@aparajita/capacitor-secure-storage";

import { nativeSecure, readSecureToken, writeSecureToken } from "@/apps/mobileSecureStorage";

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
    return "resolved";
  } catch (error) {
    // SAFETY: the shim rejects with a CapacitorException, which carries a string code.
    return (error as { code?: string }).code ?? String(error);
  }
};

test("every SecureStorage method rejects as unavailable, reads included", async () => {
  expect(await codeOf(SecureStorage.get("token"))).toBe("UNAVAILABLE");
  expect(await codeOf(SecureStorage.set("token", "value"))).toBe("UNAVAILABLE");
  expect(await codeOf(SecureStorage.keys())).toBe("UNAVAILABLE");
  expect(await codeOf(nativeSecure.internalGetItem({ prefixedKey: "openchamber.mobile.token.x", sync: false }))).toBe("UNAVAILABLE");
  expect(await codeOf(nativeSecure.internalSetItem({ prefixedKey: "openchamber.mobile.token.x", data: "secret", sync: false, access: 0 }))).toBe("UNAVAILABLE");
  expect(await codeOf(nativeSecure.internalRemoveItem({ prefixedKey: "openchamber.mobile.token.x", sync: false }))).toBe("UNAVAILABLE");
});

test("packages/ui reports a token write as failed and keeps the token nowhere in plain text", async () => {
  expect(await writeSecureToken("https://example.invalid", "secret-token")).toBe(false);
  expect(await readSecureToken("https://example.invalid")).toBe(undefined);
  for (let index = 0; index < localStorage.length; index++) {
    expect(localStorage.getItem(localStorage.key(index) ?? "") ?? "").not.toContain("secret-token");
  }
});

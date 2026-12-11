import "../../src/host/install";

import { expect, test } from "nsh/test";

import { SecureStorage } from "@aparajita/capacitor-secure-storage";

const UNAVAILABLE = { code: "UNAVAILABLE" };

test("every SecureStorage method rejects as unavailable, reads included", async () => {
  await expect(SecureStorage.get("token")).rejects.toMatchObject(UNAVAILABLE);
  await expect(SecureStorage.set("token", "value")).rejects.toMatchObject(UNAVAILABLE);
  await expect(SecureStorage.keys()).rejects.toMatchObject(UNAVAILABLE);
  await expect(SecureStorage.internalGetItem({ prefixedKey: "openchamber.mobile.token.x", sync: false })).rejects.toMatchObject(UNAVAILABLE);
  await expect(SecureStorage.internalRemoveItem({ prefixedKey: "openchamber.mobile.token.x", sync: false })).rejects.toMatchObject(UNAVAILABLE);
});

test("a refused write keeps the secret nowhere in plain storage", async () => {
  await expect(SecureStorage.internalSetItem({ prefixedKey: "openchamber.mobile.token.x", data: "secret-token", sync: false, access: 0 })).rejects.toMatchObject(UNAVAILABLE);
  for (let index = 0; index < localStorage.length; index++) {
    expect(localStorage.getItem(localStorage.key(index) ?? "") ?? "").not.toContain("secret-token");
  }
});

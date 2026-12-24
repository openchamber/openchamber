import { Storage, Text, View, mount } from "nsh";

import "../../src/host/install";

import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { SecureStore } from "openchamber-native";

import { nativeSecure } from "@/apps/mobileSecureStorage";

import { restoreNativeErrors } from "../support/native-error";

restoreNativeErrors(SecureStore);

type Rejection = { code?: string; data?: { reason?: string; status?: number } };

async function step(name: string, run: () => Promise<string>) {
  const result = await run().catch((error: Error) => `error ${error.name}: ${error.message}`);
  await Storage.setItem(name, result);
}

/** The rejection's code, reason and status, or "resolved". */
async function rejection(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return "resolved";
  } catch (error) {
    // SAFETY: the shim rejects with a StorageError, a CapacitorException with a string code and optional data.
    const { code, data } = error as Rejection;
    return [code, data?.reason, data?.status].filter((part) => part !== undefined).join(" ");
  }
}

async function exercise() {
  await step("roundTrip", async () => {
    await SecureStorage.set("profile", { name: "A" });
    return JSON.stringify(await SecureStorage.get("profile"));
  });
  await step("date", async () => {
    await SecureStorage.set("when", new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 6)));
    const value = await SecureStorage.get("when");
    return value instanceof Date ? value.toISOString() : `not a date: ${String(value)}`;
  });
  await step("item", async () => {
    await SecureStorage.setItem("token", "secret-token");
    return String((await SecureStorage.getItem("token")) === "secret-token");
  });
  await step("missing", async () => String(await SecureStorage.get("nothing")));
  await step("internal", async () => {
    await nativeSecure.internalSetItem({ prefixedKey: "openchamber.mobile.token.x", data: "t1", sync: false, access: 0 });
    const { data } = await nativeSecure.internalGetItem({ prefixedKey: "openchamber.mobile.token.x", sync: false });
    const first = await nativeSecure.internalRemoveItem({ prefixedKey: "openchamber.mobile.token.x", sync: false });
    const second = await nativeSecure.internalRemoveItem({ prefixedKey: "openchamber.mobile.token.x", sync: false });
    return `${data} ${first.success} ${second.success}`;
  });
  await step("backend", () => SecureStorage.getBackend());
  await step("keys", async () => (await SecureStorage.keys()).join(","));
  await step("locked", () => rejection(SecureStorage.get("locked")));
  await step("denied", () => rejection(SecureStorage.set("denied", 1)));
  await step("unsupported", () => rejection(SecureStorage.getItem("unsupported")));
  await step("corrupt", () => rejection(SecureStorage.getItem("corrupt")));
  await step("sync", () => rejection(SecureStorage.set("synced", 1, true, true)));
  await step("missingKey", () => rejection(SecureStorage.set("", 1)));
  await step("clear", async () => {
    await SecureStorage.setItem("stuck", "v");
    const cleared = await rejection(SecureStorage.clear());
    return `${cleared} | ${(await SecureStorage.keys()).join(",")}`;
  });
  await Storage.setItem("done", "yes");
}

function SecureStorageApp() {
  void exercise();
  return (
    <View testID="fixture">
      <Text>secure storage</Text>
    </View>
  );
}

mount(SecureStorageApp);

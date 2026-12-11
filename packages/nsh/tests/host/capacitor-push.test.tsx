import "../../src/host/install";

import { expect, test } from "nsh/test";

import { PushNotifications } from "@capacitor/push-notifications";

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
    return "resolved";
  } catch (error) {
    // SAFETY: the shim rejects with a CapacitorException, which carries a string code.
    return (error as { code?: string }).code ?? String(error);
  }
};

test("push permission and delivered notifications reject as unavailable, never answer denied or none", async () => {
  expect(await codeOf(PushNotifications.checkPermissions())).toBe("UNAVAILABLE");
  expect(await codeOf(PushNotifications.requestPermissions())).toBe("UNAVAILABLE");
  expect(await codeOf(PushNotifications.register())).toBe("UNAVAILABLE");
  expect(await codeOf(PushNotifications.getDeliveredNotifications())).toBe("UNAVAILABLE");
});

test("a push listener can be added and removed, since no push event will come", async () => {
  const handle = await PushNotifications.addListener();
  await handle.remove();
  await PushNotifications.removeAllListeners();
});

import "../../src/host/install";

import { expect, test } from "nsh/test";

import { App } from "@capacitor/app";

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
    return "resolved";
  } catch (error) {
    // SAFETY: the shim rejects with a CapacitorException, which carries a string code.
    return (error as { code?: string }).code ?? String(error);
  }
};

test("App listeners come off one by one or all at once, and an event the app lacks rejects", async () => {
  const first = await App.addListener("resume", () => undefined);
  await App.addListener("appStateChange", () => undefined);
  await first.remove();
  expect(await codeOf(App.removeAllListeners())).toBe("resolved");
  // SAFETY: an event name the shim does not know, as a caller with a newer @capacitor/app could pass.
  expect(await codeOf(App.addListener("appRestoredResult" as "resume", () => undefined))).toBe("UNIMPLEMENTED");
});

test("minimizing the app rejects as unimplemented", async () => {
  expect(await codeOf(App.minimizeApp())).toBe("UNIMPLEMENTED");
  expect([true, false]).toContain((await App.getState()).isActive);
});

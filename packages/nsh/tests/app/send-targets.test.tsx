import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";

const INPUT = "id:composer-input";
const openApp = async () => {
  const app = await open("./send-targets-app.tsx", {
    platform: "macos", width: 1280, height: 900, modules: { "openchamber-native": { "Data.prompt": () => undefined } },
  });
  await app.waitFor("id:composer-form-footer");
  return app;
};
const calls = (app: App) => (app.storage()[PROBE_KEY] ?? "").split("\n");
const inShell = (app: App) => app.accessibility(INPUT)?.name === t("chat.chatInput.placeholder.shell");
const runInFirst = async (app: App) => {
  await app.type(INPUT, "!");
  await app.waitUntil(() => inShell(app));
  await app.type(INPUT, "ls");
  await app.keyboard.press("enter");
  await app.waitUntil(() => calls(app).some((call) => call.startsWith("shell:ses_1:")));
  await app.press("id:second");
  await app.waitUntil(() => !inShell(app));
};

describe("an action finishes for the chat it started in", () => {
  test("a shell command that ends leaves another chat's shell mode alone", async () => {
    const app = await openApp();
    await runInFirst(app);
    await app.type(INPUT, "!");
    await app.waitUntil(() => inShell(app));
    await app.press("id:finish");
    await app.type(INPUT, "pwd");
    await app.clear(INPUT);
    expect(inShell(app)).toBe(true);
  });

  test("the composer stays in shell mode after a command, as in React", async () => {
    const app = await openApp();
    await app.type(INPUT, "!");
    await app.waitUntil(() => inShell(app));
    await app.type(INPUT, "ls");
    await app.keyboard.press("enter");
    await app.waitUntil(() => calls(app).some((call) => call.startsWith("shell:ses_1:")));
    await app.press("id:finish");
    await app.waitUntil(() => inShell(app));
    await app.type(INPUT, "pwd");
    await app.keyboard.press("enter");
    await app.waitUntil(() => calls(app).filter((call) => call.startsWith("shell:ses_1:")).length === 2);
  });

  test("a chat whose folder is gone does not mark the one shown since", async () => {
    const app = await openApp();
    await runInFirst(app);
    await app.press("id:folder-gone");
    await app.type(INPUT, "Hello");
    expect(app.count("id:composer-folder-missing")).toBe(0);
  });

  test("a message keeps the agents and the model of its own chat", async () => {
    const app = await openApp();
    await app.press("id:hold");
    await app.type(INPUT, "Ask @one-helper please");
    await app.keyboard.press("mod+enter");
    await app.waitUntil(() => app.value(INPUT) === "");
    await app.press("id:second");
    await app.press("id:finish");
    await app.waitUntil(() => calls(app).some((call) => call.startsWith("sent:")));
    expect(calls(app)).toContain("sent:ses_1:one-provider:one-helper");
  });

  test("the permission mode of an open side chat is written to the side chat", async () => {
    const app = await openApp();
    await app.press("id:cycle-mode");
    await app.waitUntil(() => calls(app).some((call) => call.startsWith("mode-of:")));
    expect(calls(app)).toContain("mode-of:ses_fork");
    expect(calls(app)).not.toContain("mode-of:ses_parent");
  });

  test("a parallel run does not start from a draft opened while its files were read", async () => {
    for (const other of [false, true]) {
      const app = await openApp();
      await app.press("id:run-open");
      await app.waitUntil(() => app.texts().includes("run open idle"));
      await app.press("id:run-launch");
      await app.waitUntil(() => app.texts().includes("run open launching"));
      if (other) await app.press("id:next-draft");
      await app.press("id:file-read");
      if (other) await app.waitUntil(() => app.texts().includes("run open idle"));
      else await app.waitUntil(() => calls(app).some((call) => call.startsWith("run:")));
      expect(calls(app).some((call) => call.startsWith("run:"))).toBe(!other);
    }
  });

  test("a parallel run that started empties the composer only while it holds the text it ran", async () => {
    for (const typedSince of [false, true]) {
      const app = await openApp();
      await app.press("id:run-open");
      await app.waitUntil(() => app.texts().includes("run open idle"));
      await app.press("id:run-launch");
      await app.press("id:file-read");
      await app.waitUntil(() => calls(app).some((call) => call.startsWith("run:")));
      if (typedSince) await app.press("id:type-since");
      await app.press("id:finish");
      await app.waitUntil(() => app.texts().includes("run closed idle"));
      expect(calls(app).includes("run-cleared")).toBe(!typedSince);
    }
  });
});

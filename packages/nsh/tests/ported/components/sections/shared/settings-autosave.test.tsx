import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { AUTOSAVE_KEY } from "./settings-autosave-keys";

const logOf = (app: App): string[] => JSON.parse(app.storage()[AUTOSAVE_KEY] ?? "[]");
const start = (mode: string) => open("./settings-autosave-app.tsx", { platform: "macos", host: { params: { mode } } });
const settle = (app: App) => app.wait(50);
const failureTexts = (app: App, reason: string) => app.texts().filter((text) => text.includes(reason));

describe("useAutosave", () => {
  test("does not write until something asks it to", async () => {
    const app = await start("saved");
    await settle(app);
    expect(logOf(app)).toEqual([]);
  });

  for (const mode of ["saved", "unchanged"]) {
    test(`a ${mode} save stays silent`, async () => {
      const app = await start(mode);
      await app.press("id:request");
      await app.waitUntil(() => logOf(app).length === 1);
      await settle(app);
      expect(app.count("role:alert")).toBe(0);
      expect(app.texts().some((text) => text.includes("Command is required"))).toBe(false);
    });
  }

  test("a refused save shows the reason", async () => {
    const app = await start("failed");
    await app.press("id:request");
    await app.waitUntil(() => failureTexts(app, "Command is required").length === 1);
  });

  test("a thrown error is reported instead of escaping the page", async () => {
    const app = await start("throw");
    await app.press("id:request");
    await app.waitUntil(() => failureTexts(app, "disk is full").length === 1);
  });

  test("leaving a text field commits", async () => {
    const app = await start("saved");
    await app.type("id:text", "a");
    await app.keyboard.press("tab");
    await app.waitUntil(() => logOf(app).length === 1);
  });

  test("an edit is written to its own item when another one opens in the same moment", async () => {
    const app = await start("item");
    await app.press("id:edit");
    await app.press("id:save-and-leave");
    await app.waitUntil(() => logOf(app).length === 1);
    expect(logOf(app)).toEqual(["write:first=typed"]);
  });

  test("a control that changes a value and saves at once writes the new value", async () => {
    const app = await start("item");
    await app.press("id:set-and-save");
    await app.waitUntil(() => logOf(app).length === 1);
    expect(logOf(app)).toEqual(["write:first=on"]);
  });

  test("the last request decides the outcome when saves overlap", async () => {
    const app = await start("pending");
    await app.press("id:request");
    await app.waitUntil(() => logOf(app).length === 1);
    await app.press("id:request");
    await settle(app);
    await app.press("id:resolve-outdated");
    await app.waitUntil(() => logOf(app).length === 2);
    await app.press("id:resolve-ok");
    await settle(app);
    expect(failureTexts(app, "changed on disk")).toEqual([]);
  });

  test("requests made during a save collapse into one follow-up save", async () => {
    const app = await start("pending");
    await app.press("id:request");
    await app.waitUntil(() => logOf(app).length === 1);
    await app.press("id:request");
    await app.press("id:request");
    await app.press("id:request");
    await settle(app);
    expect(logOf(app)).toEqual(["call:1"]);
    await app.press("id:resolve-ok");
    await app.waitUntil(() => logOf(app).length === 2);
    await app.press("id:resolve-refused");
    await app.waitUntil(() => failureTexts(app, "second write refused").length === 1);
    expect(logOf(app)).toEqual(["call:1", "call:2"]);
  });

  test("a save waiting for another one is dropped when the app switches to another machine", async () => {
    const app = await start("pending");
    await app.press("id:request");
    await app.waitUntil(() => logOf(app).length === 1);
    await app.press("id:request");
    await app.press("id:switch-machine");
    await app.press("id:resolve-ok");
    await settle(app);
    expect(logOf(app)).toEqual(["call:1"]);
    await app.press("id:request");
    await app.waitUntil(() => logOf(app).length === 2);
  });

  test("a follow-up save does not start after the page unmounts", async () => {
    const app = await start("pending");
    await app.press("id:request");
    await app.waitUntil(() => logOf(app).length === 1);
    await app.press("id:request");
    await settle(app);
    await app.press("id:unmount");
    await app.press("id:resolve-outdated");
    await settle(app);
    expect(logOf(app)).toEqual(["call:1"]);
    expect(failureTexts(app, "changed on disk")).toEqual([]);
  });
});

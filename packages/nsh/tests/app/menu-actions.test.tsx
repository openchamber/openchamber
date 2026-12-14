import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { OTHER_DIRECTORY, SWITCHES_KEY } from "./menu-actions-keys";

const openApp = (platform: "macos" | "linux") => open("./menu-actions-app.tsx", { platform, width: 1280, height: 860 });

const switches = (app: App): string[] => JSON.parse(app.storage()[SWITCHES_KEY] ?? "[]");

describe("menu-only shortcuts", () => {
  test("Open Git Panel's shortcut opens the Git surface of the current directory", async () => {
    const app = await openApp("macos");
    expect(app.count("id:body-git")).toBe(0);
    await app.keyboard.press("mod+shift+g");
    expect(app.count("id:panel-card")).toBe(1);
    expect(app.count("id:body-git")).toBe(1);
  });

  test("off macOS, Next and Previous Project switch the store's project and the native one", async () => {
    const app = await openApp("linux");
    await app.keyboard.press("ctrl+alt+down");
    expect(app.texts()).toContain("project:beta");
    expect(switches(app)).toEqual([OTHER_DIRECTORY]);
    await app.keyboard.press("ctrl+alt+up");
    expect(app.texts()).toContain("project:alpha");
    expect(switches(app)).toHaveLength(2);
  });

  test("on macOS the project keys stay unbound, as its menu has no such items", async () => {
    const app = await openApp("macos");
    await app.keyboard.press("ctrl+alt+down");
    expect(app.texts()).toContain("project:alpha");
    expect(switches(app)).toEqual([]);
  });
});

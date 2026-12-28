import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { CALLS_KEY, DIRECTORY, TITLE_A, TITLE_B } from "./shell-keys";

const openShell = (platform: "macos" | "windows" | "linux" | "web" = "macos") => open("./number-shortcuts-app.tsx", { platform, width: 1280, height: 860 });

const calls = (app: App): string[] => JSON.parse(app.storage()[CALLS_KEY] ?? "[]");

describe("NumberShortcuts", () => {
  test("Cmd+Option and a number open the surface with that place in the rail, which has no Browser on macOS", async () => {
    const app = await openShell();
    await app.waitFor("id:shell-rail-surface-terminal");
    expect(app.count("id:shell-rail-surface-browser")).toBe(0);
    const shown = ["context", "git", "walkthrough", "editor", "terminal", "notes"].filter((id) => app.count(`id:shell-rail-surface-${id}`) === 1);
    await app.keyboard.press(`mod+alt+${shown.indexOf("terminal") + 1}`);
    expect(calls(app)).toContain(`open:${DIRECTORY}:terminal`);
  });

  for (const [platform, shown] of [["windows", 0], ["linux", 0], ["web", 1]] as const) {
    test(`the rail ${shown ? "has" : "has no"} Browser on ${platform}`, async () => {
      const app = await openShell(platform);
      await app.waitFor("id:shell-rail-surface-terminal");
      expect(app.count("id:shell-rail-surface-browser")).toBe(shown);
    });
  }

  test("Cmd and a number open the chat tab with that number", async () => {
    const app = await openShell();
    await app.waitFor(`text:${TITLE_A}`);
    await app.keyboard.press("mod+2");
    await app.waitFor(`text:${TITLE_B}`);
    await app.keyboard.press("mod+1");
    await app.waitFor(`text:${TITLE_A}`);
  });
});

import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const fits = (app: App) => app.accessibility("id:fits")?.name;

async function after(app: App, button: string, expected: string) {
  await app.press(`id:${button}`);
  await app.waitUntil(() => fits(app) === expected);
}

const openApp = () => open("./usePlaceholderFitsOneLine-app.tsx", { platform: "macos" });

describe("usePlaceholderFitsOneLine", () => {
  test("keeps the full text when the editor is wide enough for it", async () => {
    const app = await openApp();
    await after(app, "wide", "fits");
  });

  test("reports a miss when the full text would wrap", async () => {
    const app = await openApp();
    await after(app, "narrow", "wraps");
  });

  test("follows a change of text at the same width", async () => {
    const app = await openApp();
    await after(app, "at-400", "wraps");
    await after(app, "short-at-400", "fits");
  });

  test("keeps the full text while the editor has no width", async () => {
    const app = await openApp();
    await after(app, "no-width", "fits");
  });

  test("a measure of the previous text decides nothing for the new one", async () => {
    const app = await openApp();
    await after(app, "at-400", "wraps");
    await app.press("id:text-only");
    await app.press("id:no-width");
    await app.press("id:text-only");
    expect(fits(app)).toBe("wraps");
  });
});

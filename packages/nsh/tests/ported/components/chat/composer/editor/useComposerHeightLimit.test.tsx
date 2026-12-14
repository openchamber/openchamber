import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const limit = (app: App) => app.accessibility("id:limit")?.name;

async function after(app: App, button: string, expected: string) {
  await app.press(`id:${button}`);
  await app.waitUntil(() => limit(app) === expected);
}

const openApp = () => open("./useComposerHeightLimit-app.tsx", { platform: "macos" });

// packages/ui's composerHeightLimit.test.ts covers heightLimit.ts, which the hook calls
// unchanged (a shared module); these cases are written from the hook's source: when it
// measures, what it measures from, and what it keeps.
describe("useComposerHeightLimit", () => {
  test("no limit while inactive, whatever the layout", async () => {
    const app = await openApp();
    await after(app, "plain", "null");
  });

  test("the lines' height plus the editor's chrome, without a bound", async () => {
    const app = await openApp();
    await app.press("id:plain");
    await after(app, "activate", String(21 * 8 + 32));
  });

  test("a bound with room keeps the lines' limit, a tight one takes what is left of it", async () => {
    const app = await openApp();
    await app.press("id:activate");
    await after(app, "roomy", "200");
    // 220 of the bound, less 60 around the composer in its branch, less the 8-point gap.
    await after(app, "tight", "152");
    // Nothing left: the lines' limit stands, as getComposerHeightLimit decides.
    await after(app, "crowded", "200");
  });

  test("keeps the last limit while a part is unmeasured or the line height is unknown", async () => {
    const app = await openApp();
    await app.press("id:activate");
    await after(app, "tight", "152");
    await app.press("id:unmeasured");
    await app.press("id:no-line-height");
    await app.press("id:enable");
    expect(limit(app)).toBe("152");
  });

  test("disabling or deactivating drops the limit", async () => {
    const app = await openApp();
    await app.press("id:activate");
    await after(app, "plain", "200");
    await after(app, "disable", "null");
    await after(app, "enable", "200");
    await after(app, "deactivate", "null");
  });
});

import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const selected = (app: App) => app.accessibility("id:selected")?.name;
const revealed = (app: App) => app.accessibility("id:revealed")?.name;

// packages/ui has no test of this hook; these cases are written from its source.
describe("useAutocompleteSelectionScroll", () => {
  test("reveals the selected row on mount, on every move and on a keyboard step that stays put", async () => {
    const app = await open("./useAutocompleteSelectionScroll-app.tsx", { platform: "macos" });
    await app.waitUntil(() => revealed(app) === "0");

    await app.press("id:select-1");
    await app.waitUntil(() => revealed(app) === "0,1");

    await app.press("id:navigate");
    await app.waitUntil(() => revealed(app) === "0,1,1");
  });

  test("a row without a ref reveals nothing", async () => {
    const app = await open("./useAutocompleteSelectionScroll-app.tsx", { platform: "macos" });
    await app.waitUntil(() => revealed(app) === "0");
    await app.press("id:select-2");
    await app.waitUntil(() => selected(app) === "2");
    await app.press("id:select-3");
    await app.waitUntil(() => revealed(app) === "0,3");
    expect(selected(app)).toBe("3");
  });
});

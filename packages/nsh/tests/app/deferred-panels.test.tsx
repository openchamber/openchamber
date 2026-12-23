import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const COLUMN = 310;
const openApp = (params: Record<string, string> = {}, width = 1500) =>
  open("./deferred-panels-app.tsx", { platform: "macos", width, height: 860, host: { params } });

const main = (app: App) => app.layout("id:shell-main");
const space = (app: App, zone: string) => app.layout(`id:context-zone-space-${zone}`);

describe("context zones whose code is still loading", () => {
  test("the Session card's column is held, and the real panel takes exactly that place", async () => {
    const app = await openApp();
    await app.waitUntil(() => space(app, "right")?.width === COLUMN);
    const before = main(app);
    await app.press("id:arrive");
    await app.waitFor("id:panel-right");
    expect(app.count("id:context-zone-space-right")).toBe(0);
    await app.waitUntil(() => app.layout("id:panel-right")?.width === COLUMN);
    expect(main(app)).toEqual(before);
  });

  for (const [name, params, width] of [
    ["the right zone beside the Session card", { open: "git" }, 1700],
    ["the right zone alone", { open: "git", card: "off" }, 1500],
    ["the bottom zone", { open: "terminal" }, 1500],
    ["the left zone", { open: "notes" }, 1700],
  ] as const) {
    test(`a saved open panel is held with its saved size: ${name}`, async () => {
      const app = await openApp(params, width);
      const zone = name.includes("right") ? "right" : name.includes("bottom") ? "bottom" : "left";
      const held = zone === "right" ? 500 + ("card" in params ? 0 : COLUMN) : zone === "bottom" ? 260 : 640;
      const size = (id: string) => app.layout(id)?.[zone === "bottom" ? "height" : "width"];
      await app.waitUntil(() => size(`id:context-zone-space-${zone}`) === held);
      const before = main(app);
      await app.press("id:arrive");
      await app.waitFor(`id:panel-${zone}`);
      await app.waitUntil(() => size(`id:panel-${zone}`) === held);
      expect(main(app)).toEqual(before);
    });
  }

  test("a page over the chat keeps the whole width", async () => {
    const app = await openApp();
    await app.waitUntil(() => space(app, "right")?.width === COLUMN);
    await app.press("id:usage");
    await app.waitUntil(() => (space(app, "right")?.width ?? 0) === 0);
    const before = main(app)?.width;
    await app.press("id:arrive");
    await app.waitFor("id:context-zone-space-bottom", { state: "gone" });
    expect(main(app)?.width).toBe(before);
  });

  test("the place is given back when the panels cannot be loaded", async () => {
    const app = await openApp({ open: "git" }, 1700);
    await app.waitUntil(() => space(app, "right")?.width === 500 + COLUMN);
    const before = main(app)?.width ?? 0;
    await app.press("id:fail");
    await app.waitFor("id:context-zone-space-right", { state: "gone" });
    expect(main(app)?.width).toBe(before + 500 + COLUMN);
  });

  test("a wide left panel counts against the Session card's place", async () => {
    const app = await openApp({ open: "notes" }, 1244);
    await app.waitUntil(() => space(app, "left")?.width === 640);
    expect(space(app, "right")?.width ?? 0).toBe(0);
    expect(main(app)?.width).toBe(560);
  });
});

import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const COLUMN = 310;
const openApp = (params: Record<string, string> = {}, width = 1500) =>
  open("./deferred-panels-app.tsx", { platform: "macos", width, height: 860, host: { params } });

const main = (app: App) => app.layout("id:shell-main");
const column = (app: App) => app.layout("id:shell-status-column")?.width ?? 0;
const space = (app: App, zone: string) => app.layout(`id:context-zone-space-${zone}`);

describe("context zones whose code is still loading", () => {
  test("the Session card's column is held, and the real panel takes exactly that place", async () => {
    const app = await openApp();
    await app.waitUntil(() => column(app) === COLUMN);
    const before = main(app);
    await app.press("id:arrive");
    await app.waitFor("id:context-zone-space-right", { state: "gone" });
    expect(column(app)).toBe(COLUMN);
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
      const held = zone === "right" ? 500 : zone === "bottom" ? 260 : 640;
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
    await app.waitUntil(() => column(app) === COLUMN);
    await app.press("id:usage");
    await app.waitUntil(() => column(app) === 0);
    const before = main(app)?.width;
    await app.press("id:arrive");
    await app.waitFor("id:context-zone-space-bottom", { state: "gone" });
    expect(main(app)?.width).toBe(before);
  });

  test("the place is given back when the panels cannot be loaded", async () => {
    const app = await openApp({ open: "git" }, 1700);
    await app.waitUntil(() => space(app, "right")?.width === 500);
    const before = main(app)?.width ?? 0;
    await app.press("id:fail");
    await app.waitFor("id:context-zone-space-right", { state: "gone" });
    expect(main(app)?.width).toBe(before + 500 - 6);
  });

  test("a wide left panel counts against the Session card's place", async () => {
    const app = await openApp({ open: "notes" }, 1244);
    await app.waitUntil(() => space(app, "left")?.width === 640);
    expect(column(app)).toBe(0);
    expect(main(app)?.width).toBe(558);
  });
});

describe("two zones share the row", () => {
  const SIZES = JSON.stringify({ left: 400, right: 500, bottom: 260 });
  const width = (app: App, id: string) => app.layout(`id:${id}`)?.width ?? 0;
  const arrived = async (params: Record<string, string>, size = 1500) => {
    const app = await openApp({ sizes: SIZES, card: "off", ...params }, size);
    await app.waitUntil(() => main(app) !== null);
    const before = main(app);
    await app.press("id:arrive");
    await app.waitFor("id:context-zone-space-right", { state: "gone" });
    return { app, before };
  };

  for (const expanded of ["left", "right"]) {
    test(`the expanded ${expanded} zone leaves the other zone and the chat their widths`, async () => {
      const { app, before } = await arrived({ open: "git,notes", expanded });
      const row = width(app, "shell-row");
      const other = expanded === "left" ? { zone: "right", size: 500 } : { zone: "left", size: 400 };
      expect(width(app, `panel-${other.zone}`)).toBe(other.size);
      expect(width(app, "shell-main")).toBeGreaterThanOrEqual(320);
      expect(width(app, `panel-${expanded}`)).toBe(row - other.size - width(app, "shell-main"));
      expect(main(app)).toEqual(before);
    });
  }

  for (const zone of ["left", "right"]) {
    test(`dragging the ${zone} zone out stops with 320 left for the chat`, async () => {
      const { app } = await arrived({ open: "git,notes" });
      await app.drag(`id:panel-${zone}-resize`, { x: zone === "left" ? 900 : -900 });
      await app.waitUntil(() => width(app, "shell-main") === 320);
      expect(width(app, `panel-${zone}`)).toBe(width(app, "shell-row") - 320 - (zone === "left" ? 500 : 400));
    });
  }

  test("the bottom zone runs under the Session card and the card's column ends above it", async () => {
    const { app } = await arrived({ open: "terminal", card: "on" });
    await app.waitUntil(() => column(app) === COLUMN);
    const bottom = app.layout("id:panel-bottom");
    const card = app.layout("id:shell-status-column");
    expect(bottom?.width).toBe(width(app, "shell-main") + COLUMN + 8);
    expect((card?.y ?? 0) + (card?.height ?? 0)).toBe(bottom?.y);
  });
});

test("a hidden Session card reads no pinned knowledge, and reads it once it shows", async () => {
  const app = await openApp({ card: "off" });
  await app.waitUntil(() => main(app) !== null);
  await app.press("id:arrive");
  await app.waitFor("id:context-zone-space-right", { state: "gone" });
  expect(app.texts().filter((text) => text.startsWith("reads:"))).toEqual(["reads:0"]);
  await app.press("id:card");
  await app.waitUntil(() => column(app) === COLUMN);
  await app.waitUntil(() => app.texts().some((text) => /^reads:[1-9]/.test(text)));
});

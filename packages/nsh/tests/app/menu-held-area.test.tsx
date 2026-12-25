import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const start = () => open("./menu-held-area-app.tsx", { platform: "macos", width: 1280, height: 800 });
const gone = (app: App, id: string) => app.waitFor(`id:${id}`, { state: "gone" });

describe("the page while a menu is open", () => {
  test("a press beside a menu only closes it, and the next press reaches the page", async () => {
    const app = await start();
    await app.press("id:first");
    await app.waitFor("id:first-item");
    await app.press("id:page");
    await gone(app, "first-item");
    expect(app.texts()).toContain("page:0");
    expect(app.texts()).toContain("behind:1");
    await app.press("id:page");
    expect(app.texts()).toContain("page:1");
  });

  test("a press beside a context menu only closes it", async () => {
    const app = await start();
    await app.rightClick("id:row");
    await app.waitFor("id:row-item");
    await app.press("id:page");
    await gone(app, "row-item");
    expect(app.texts()).toContain("page:0");
  });

  test("a press on another menu's button opens that menu at once", async () => {
    const app = await start();
    await app.press("id:first");
    await app.waitFor("id:first-item");
    await app.press("id:second");
    await app.waitFor("id:second-item");
    await gone(app, "first-item");
  });

  test("the sidebar stays live, as React's does", async () => {
    const app = await start();
    await app.press("id:first");
    await app.waitFor("id:first-item");
    await app.press("id:sidebar");
    expect(app.texts()).toContain("sidebar:1");
  });

  test("a menu that React does not make modal leaves the page live", async () => {
    const app = await start();
    await app.press("id:loose");
    await app.waitFor("id:loose-item");
    await app.press("id:page");
    expect(app.texts()).toContain("page:1");
  });

  test("a menu in a dialog covers the dialog's controls until it closes", async () => {
    const app = await start();
    await app.press("id:open-dialog");
    await app.waitFor("id:inside");
    await app.press("id:inside");
    await app.waitFor("id:inside-item");
    await app.press("id:field");
    expect(app.texts()).toContain("field:0");
    await app.keyboard.press("escape");
    await gone(app, "inside-item");
    expect(app.count("id:dialog")).toBe(1);
    await app.press("id:field");
    expect(app.texts()).toContain("field:1");
  });
});

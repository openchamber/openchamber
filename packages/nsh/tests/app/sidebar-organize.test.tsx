import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const openSidebar = (scenario: string) => open("./sidebar-organize-app.tsx", {
  platform: "macos", width: 1000, height: 800, host: { params: { scenario } },
});
const topOf = (app: App, selector: string): number => {
  const layout = app.layout(selector);
  if (!layout) throw new Error(`${selector} is not on screen`);
  return layout.y;
};

test("projects sorted by recent activity stay put under the pointer and move once it leaves", async () => {
  const app = await openSidebar("recent");
  await app.waitFor("text:Beta chat");
  expect(topOf(app, "text:Alpha")).toBeLessThan(topOf(app, "text:Beta"));
  await app.hover("text:Beta chat");
  await app.press("text:Beta chat");
  await app.wait(300);
  expect(topOf(app, "text:Alpha")).toBeLessThan(topOf(app, "text:Beta"));
  await app.hover("id:edit-section");
  await app.waitUntil(() => topOf(app, "text:Beta") < topOf(app, "text:Alpha"));
});

test("the order also stays while the mouse is on a menu of the list", async () => {
  const app = await openSidebar("recent");
  await app.waitFor("text:Beta chat");
  await app.hover("text:Beta");
  await app.rightClick("text:Beta");
  await app.waitFor("text:Copy path");
  await app.hover("text:Copy path");
  await app.keyboard.press("f7");
  await app.wait(300);
  expect(app.texts()).toContain("Copy path");
  expect(topOf(app, "text:Alpha")).toBeLessThan(topOf(app, "text:Beta"));
  await app.keyboard.press("escape");
  await app.hover("id:edit-section");
  await app.waitUntil(() => topOf(app, "text:Beta") < topOf(app, "text:Alpha"));
});

test("projects in the saved order do not follow activity, under the pointer or away from it", async () => {
  const app = await openSidebar("manual");
  await app.waitFor("text:Beta chat");
  await app.press("text:Beta chat");
  await app.hover("id:edit-section");
  await app.wait(300);
  expect(topOf(app, "text:Alpha")).toBeLessThan(topOf(app, "text:Beta"));
});

test("sections cannot be dragged while one is being edited", async () => {
  const app = await openSidebar("manual");
  await app.waitFor("label:Projects section");
  await app.press("id:edit-section");
  await app.waitUntil(() => app.layout("label:Projects section") === null);
  expect(app.texts()).toContain("Projects");
});

test("pressing Customize sections again closes its panel", async () => {
  const app = await openSidebar("manual");
  await app.press("label:Customize sections");
  await app.waitFor("text:New section");
  await app.wait(200);
  await app.press("label:Customize sections");
  await app.waitUntil(() => !app.texts().includes("New section"));
});

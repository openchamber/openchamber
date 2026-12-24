import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const openList = async (sections = false) => {
  const app = await open("./sidebar-block-drag-app.tsx", { platform: "macos", width: 900, height: 700, host: { params: { sections } } });
  await app.waitFor("text:Project p1");
  return app;
};
const log = (app: App) => app.texts().find((text) => text.startsWith("log:")) ?? "";

test("a dragged project folds every block, and dropping it on a near project moves it there", async () => {
  const app = await openList();
  await app.dragAndHold("text:Project p1", { y: 62 });
  await app.waitUntil(() => !app.texts().some((text) => text.startsWith("Branch")));
  await app.wait(300);
  await app.drop();
  await app.waitFor("text:Branch p1-1");
  expect(log(app)).toBe("log:drag:project|move:0:2|drag:null");
});

test("a project held at the list's bottom edge scrolls the list and drops on the last project", async () => {
  const app = await openList();
  await app.dragAndHold("text:Project p1", { y: 560 });
  await app.waitUntil(() => app.shows("text:Project p40"));
  await app.wait(1500);
  await app.drop();
  await app.waitUntil(() => log(app).includes("move:0:39"));
});

test("Escape during a project drag opens the blocks again and keeps the order", async () => {
  const app = await openList();
  await app.dragAndHold("text:Project p1", { y: 62 });
  await app.keyboard.press("escape");
  await app.drop();
  await app.waitFor("text:Branch p1-1");
  expect(log(app)).toBe("log:drag:project|drag:null");
});

test("a focused project moves with Space, the arrows and Space", async () => {
  const app = await openList();
  for (let presses = 0; presses < 8 && !log(app).includes("drag:project"); presses += 1) {
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.wait(100);
  }
  await app.wait(200);
  await app.keyboard.press("down");
  await app.wait(300);
  await app.keyboard.press("space");
  await app.waitUntil(() => log(app).includes("move:"));
  expect(log(app)).toBe("log:drag:project|move:0:1|drag:null");
});

test("a dragged section keeps its drag while the list folds and drops on its neighbour", async () => {
  const app = await openList(true);
  await app.dragAndHold("text:Pinned", { y: 40 });
  await app.waitUntil(() => !app.texts().some((text) => text.startsWith("Branch")));
  await app.wait(300);
  await app.drop();
  await app.waitFor("text:Branch p1-1");
  expect(log(app)).toBe("log:drag:section|section:pinned:work|drag:null");
});

test("the keyboard moves a project past the rows in view and the list follows", async () => {
  const app = await openList();
  for (let presses = 0; presses < 8 && !log(app).includes("drag:project"); presses += 1) {
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.wait(100);
  }
  await app.wait(200);
  expect(app.shows("text:Project p40")).toBe(false);
  for (let steps = 0; steps < 39; steps += 1) {
    await app.keyboard.press("down");
    await app.wait(60);
  }
  await app.waitUntil(() => app.shows("text:Project p40"));
  await app.keyboard.press("space");
  await app.waitUntil(() => log(app).includes("move:0:39"));
});

test("a project header shows keyboard focus on its drag handle, and a press leaves no fill", async () => {
  const app = await open("./sidebar-block-drag-app.tsx", { platform: "macos", width: 900, height: 700, host: { params: { header: true } } });
  await app.waitFor("id:project-header-row");
  const fill = () => app.viewStyle("id:project-header-row")?.backgroundColor ?? null;
  expect([fill(), app.viewStyle("id:project-new-session")?.opacity]).toEqual([null, 0]);
  await app.keyboard.press("tab");
  expect(fill()).toBeTruthy();
  expect(app.viewStyle("id:project-new-session")?.opacity).toBe(1);
  await app.keyboard.press("tab");
  expect(fill()).toBeNull();
  await app.press("id:project-toggle");
  expect(fill()).toBeNull();
});

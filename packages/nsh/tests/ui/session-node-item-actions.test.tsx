import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const did = (app: App) => app.texts().find((text) => text.startsWith("did: "))?.slice(5) ?? "";
const start = (platform: "macos" | "web" = "macos", touchActions = false) => open("./session-node-item-actions-app.tsx", { platform, width: 800, height: 700, host: { params: { touchActions } } });
const RENAME = `text:${t("sessions.sidebar.session.menu.rename")}`;
const WORK = "id:row-actions-work";
function toFolder(app: App) {
  const from = app.layout("id:row-main");
  const to = app.layout("id:folder");
  if (!from || !to) throw new Error("no row or no folder");
  return { x: to.x + to.width / 2 - from.x - from.width / 2, y: to.y + to.height / 2 - from.y - from.height / 2 };
}

test("a press opens the chat once", async () => {
  const app = await start();
  await app.press("id:row-main");
  expect(did(app)).toBe("open plain");
});

test("the quick buttons track, archive and with Shift delete, without opening the chat", async () => {
  const app = await start();
  await app.hover("id:row-main");
  await app.press(WORK);
  await app.press(`role:button[${t("sessions.sidebar.bulkActions.archive")}]`);
  await app.keyboard.down("shift");
  await app.hover("id:outside");
  await app.hover("id:row-main");
  await app.press(`role:button[${t("sessions.sidebar.bulkActions.delete")}]`);
  await app.keyboard.up("shift");
  expect(did(app)).toBe("track, archive plain, delete plain");
});

test("a quick button shows its own hint, and the title its preview", async () => {
  const app = await start();
  const titles = () => app.texts().filter((text) => text === "Ship the release").length;
  await app.hover("id:row-main");
  await app.waitUntil(() => titles() === 2);
  await app.hover("id:outside");
  await app.waitUntil(() => titles() === 1);
  await app.hover(WORK);
  await app.waitFor(`text:${t("sessions.sidebar.session.work.track")}`);
});

test("a right click opens the menu and not the chat", async () => {
  const app = await start();
  await app.rightClick("id:row-main");
  await app.waitFor(RENAME);
  expect(did(app)).toBe("");
});

test("Shift+F10 opens the menu of the row that holds the focus", async () => {
  const app = await start();
  for (let step = 0; step < 6 && !app.shows(RENAME); step++) {
    await app.keyboard.press("tab");
    await app.keyboard.press("shift+f10");
  }
  await app.waitFor(RENAME);
  await app.keyboard.press("escape");
  await app.waitFor(RENAME, { state: "gone" });
});

test("a dragged row lands in the folder and does not open", async () => {
  const app = await start();
  await app.dragAndHold("id:row-main", toFolder(app));
  await app.waitFor("text:over the folder");
  await app.drop();
  await app.waitUntil(() => did(app) !== "");
  expect(did(app)).toBe("drop plain on folder");
});

test("the menu button exists only where a row always shows its actions, and opens the menu there", async () => {
  expect((await start()).count("id:row-actions-menu-button")).toBe(0);
  const app = await start("web", true);
  await app.press("id:row-actions-menu-button");
  await app.waitFor(RENAME);
  expect(did(app)).toBe("");
});

test("a preview that waits for its delay still opens when the row updates meanwhile", async () => {
  const app = await start();
  await app.hover("id:row-main");
  await app.keyboard.press("f9");
  await app.waitUntil(() => app.texts().filter((text) => text === "Ship the release").length === 2);
});

test("a quick button's hint goes with the focus after the button changed its meaning", async () => {
  const app = await start("web");
  const done = `text:${t("sessions.sidebar.session.work.markDone")}`;
  for (let step = 0; step < 6 && !did(app).includes("track"); step++) {
    await app.keyboard.press("tab");
    if (app.shows(`text:${t("sessions.sidebar.session.work.track")}`)) await app.keyboard.press("enter");
  }
  expect(did(app)).toBe("track");
  await app.waitFor(done);
  await app.keyboard.press("tab");
  await app.waitFor(done, { state: "gone" });
});

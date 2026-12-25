import { describe, expect, open, test, type App } from "nsh/test";

type Params = { list: "ready" | "error"; failed?: string; worktrees?: "error"; refresh?: "on-press" };

const openSidebar = async (params: Params) => {
  const app = await open("./sidebar-folder-authority-app.tsx", { width: 320, height: 840, platform: "macos", host: { params } });
  await app.waitFor("text:Alpha task");
  await app.waitFor("text:Plain chat");
  await app.wait(300);
  return app;
};
const filed = (app: App) => (app.texts().find((text) => text.startsWith("filed:")) ?? "").slice("filed:".length).split("|");
const drag = async (app: App, chat: string, folder: string) => {
  const from = app.layout(`text:${chat}`);
  const to = app.layout(`text:${folder}`);
  if (!from || !to) throw new Error(`${chat} or ${folder} is not in the sidebar`);
  await app.dragAndHold(`text:${chat}`, { y: to.y - from.y });
  await app.wait(300);
  await app.drop();
  await app.wait(300);
};

describe("which folders a chat may move between while the chats load", () => {
  test("folder entries survive a failed chat load: no chat moves and no archived chat is filed", async () => {
    const app = await openSidebar({ list: "error" });
    await drag(app, "Alpha task", "Alpha later");
    await drag(app, "Plain chat", "Chats later");
    expect(filed(app)).toEqual(["Alpha now=a", "Chats now=c"]);
  });

  test("folder entries survive a partial chat load: a project whose own read failed keeps them", async () => {
    const app = await openSidebar({ list: "ready", failed: "/work/alpha" });
    await drag(app, "Alpha task", "Alpha later");
    expect(filed(app)).toContain("Alpha now=a");
  });

  test("one project that failed to load blocks neither another project's folders nor Chats", async () => {
    const app = await openSidebar({ list: "ready", failed: "/work/beta" });
    await drag(app, "Alpha task", "Alpha later");
    await drag(app, "Plain chat", "Chats later");
    expect(filed(app)).toContain("Alpha later=a");
    expect(filed(app)).toContain("Chats later=c");
  });

  test("a drag goes on when the list is read again between the press and the first move", async () => {
    const app = await openSidebar({ list: "ready", refresh: "on-press" });
    await drag(app, "Alpha task", "Alpha later");
    expect(filed(app)).toContain("Alpha later=a");
  });

  test("an archived chat is filed once the list is complete, but not in a project whose worktrees could not be read", async () => {
    const complete = await openSidebar({ list: "ready" });
    expect(filed(complete).some((entry) => entry.endsWith("=old"))).toBe(true);
    const unread = await openSidebar({ list: "ready", worktrees: "error" });
    expect(filed(unread).some((entry) => entry.endsWith("=old"))).toBe(false);
  });
});

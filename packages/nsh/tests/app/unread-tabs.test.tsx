import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { FAILED, OPEN, UNREAD } from "./unread-tabs-keys";

const openApp = async (): Promise<App> => {
  const app = await open("./unread-tabs-app.tsx", { platform: "macos", width: 1280, height: 860 });
  await app.waitFor("text:Unread chat");
  return app;
};
const all = [FAILED, OPEN, UNREAD].join(",");
const shows = (app: App, text: string) => app.waitUntil(() => app.texts().includes(text));

describe("chats become read where they are read", () => {
  test("coming back to the window reads the open chat only", async () => {
    const app = await openApp();
    expect(app.texts()).toContain(`unread:${all}`);
    await app.host.send("focus", null);
    await shows(app, `unread:${FAILED},${UNREAD}`);
  });

  test("a chat shown in the side panel is read, and stays read while the panel shows it", async () => {
    const app = await openApp();
    await app.host.send("panel-chat", UNREAD);
    await shows(app, `unread:${FAILED},${OPEN}`);
    await app.host.send("finish-turn", UNREAD);
    await shows(app, `unread:${FAILED},${OPEN}`);
    await app.host.send("panel-chat", null);
    await app.host.send("finish-turn", UNREAD);
    await shows(app, `unread:${all}`);
  });

  test("a side panel chat stays unread while nobody looks at the window", async () => {
    const app = await openApp();
    await app.host.send("attended", false);
    await app.host.send("panel-chat", UNREAD);
    expect(app.texts()).toContain(`unread:${all}`);
    await app.host.send("attended", true);
    await app.host.send("focus", null);
    await shows(app, `unread:${FAILED}`);
  });
});

describe("chat tabs", () => {
  test("Alt-click marks the tab's chat read and keeps the open one", async () => {
    const app = await openApp();
    await app.keyboard.down("alt");
    await app.press("text:Unread chat");
    await app.keyboard.up("alt");
    await shows(app, `unread:${FAILED},${OPEN}`);
    expect(app.texts()).toContain(`current:${OPEN}`);
  });

  test("Shift-click opens the tab's chat in the side panel and keeps the open one", async () => {
    const app = await openApp();
    await app.keyboard.down("shift");
    await app.press("text:Unread chat");
    await app.keyboard.up("shift");
    await shows(app, `panel:session:${UNREAD}`);
    expect(app.texts()).toContain(`current:${OPEN}`);
  });
});

describe("a chat that moved to another folder", () => {
  test("its tab follows the chat's new folder, so naming it there shows on the tab", async () => {
    const app = await openApp();
    await app.host.send("move", UNREAD);
    await app.host.send("name-moved", UNREAD);
    await app.waitFor(`label:${t("sessions.aiRename.generating")}`);
  });
});

describe("chat menu", () => {
  test("Open in new tab keeps and opens the chat the menu was opened for", async () => {
    const app = await openApp();
    await app.rightClick("text:Unread chat");
    await app.press(`text:${t("sessions.sidebar.session.menu.openIn")}`);
    await app.press(`text:${t("sessions.sidebar.session.menu.openInNewTabTarget")}`);
    await shows(app, "preview:none");
    await shows(app, `current:${UNREAD}`);
  });

  test("a running chat cannot be moved", async () => {
    const app = await openApp();
    await app.host.send("run", UNREAD);
    await app.rightClick("text:Unread chat");
    const move = "id:shell-header-session-menu-move-to";
    await app.waitFor(move);
    expect(app.accessibility(move)?.disabled).toBe(true);
  });

  test("the menu of a chat on an offline computer is disabled", async () => {
    const app = await openApp();
    await app.rightClick("text:Offline chat");
    const copy = `label:${t("sessions.sidebar.session.menu.rename")}`;
    await app.waitFor(copy);
    expect(app.accessibility(copy)?.disabled).toBe(true);
  });
});

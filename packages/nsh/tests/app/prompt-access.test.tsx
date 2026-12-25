import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { CHECKOUT, REQUESTS, type Place } from "./prompt-access-keys";

const BANNER = "id:slot-read-only";
const MOVE = "id:slot-move";

const openApp = async (worktrees: "loading" | "loaded" = "loaded") => {
  const app = await open("./prompt-access-app.tsx", { width: 920, height: 720, platform: "macos" });
  await app.waitFor("id:writable");
  if (worktrees === "loaded") await app.press("id:worktrees-load");
  return app;
};
const openChat = async (app: App, place: Place) => {
  await app.press(`id:open-${place}`);
  await app.wait(300);
};
const expectWritable = (app: App) => {
  expect(app.count(BANNER)).toBe(0);
  expect(app.count("id:writable")).toBe(1);
};
const expectBanner = async (app: App, text: string) => {
  await app.waitFor(BANNER);
  expect(app.texts()).toContain(text);
};

describe("where a chat can be written to", () => {
  test("a chat in a project or in its worktree keeps the composer", async () => {
    const app = await openApp();
    for (const place of ["project", "worktree"] as const) {
      await openChat(app, place);
      expectWritable(app);
    }
  });

  test("a chat in a worktree stays writable while the worktrees load, and when the read fails", async () => {
    const app = await openApp("loading");
    await openChat(app, "worktree");
    expectWritable(app);
    await app.press("id:worktrees-fail");
    await app.wait(100);
    expectWritable(app);
    await app.press("id:worktrees-load");
    await app.wait(100);
    expectWritable(app);
  });

  test("a subagent's chat outside every project names its folder, has no Move and keeps the banner while worktrees load again", async () => {
    const app = await openApp();
    await openChat(app, "outsideChild");
    await expectBanner(app, t("chat.container.readOnlyFolderOutsideBanner", { name: "notes" }));
    expect(app.count(MOVE)).toBe(0);
    await app.press("id:worktrees-again");
    await app.wait(100);
    expect(app.count(BANNER)).toBe(1);
  });

  test("a chat of its own outside every project keeps the composer: the server is still adding its folder", async () => {
    const app = await openApp();
    await openChat(app, "outside");
    expectWritable(app);
  });

  test("a chat whose folder is gone offers Move, which opens the project dialog", async () => {
    const app = await openApp();
    await openChat(app, "gone");
    await expectBanner(app, t("chat.container.readOnlyFolderMissingBanner", { name: "gone" }));
    await app.press(MOVE);
    await app.waitFor("role:dialog[Move session]");
  });

  test("a read-only chat still shows its queued message, which can be removed but not edited or sent", async () => {
    const app = await openApp();
    await openChat(app, "gone");
    await app.waitFor("id:read-only-queue-row-q1-remove");
    expect(app.texts()).toContain("Run the tests");
    expect(app.count("id:read-only-queue-row-q1-edit")).toBe(0);
    expect(app.count("id:read-only-queue-row-q1-send")).toBe(0);
  });

  test("a gone folder on a machine names the machine and Move goes to its one matching checkout", async () => {
    const app = await openApp();
    await openChat(app, "machine");
    await expectBanner(app, t("chat.container.readOnlyFolderMissingBannerOnMachine", { name: "old-tree", machine: "Workshop" }));
    expect(app.accessibility(MOVE)?.name).toBe(t("chat.folderMissing.moveToCheckout"));
    await app.press(MOVE);
    await app.waitUntil(() => app.storage()[REQUESTS] === JSON.stringify([`machine ${CHECKOUT}`]));
    expect(app.count("role:dialog[Move session]")).toBe(0);
  });

  test("a deleted space's chat names the space and has no Move", async () => {
    const app = await openApp();
    await openChat(app, "space");
    await expectBanner(app, t("spaces.archive.readOnlyBanner", { name: "Lab" }));
    expect(app.count(MOVE)).toBe(0);
  });

  test("a chat moved to another machine and a subagent's chat are read-only, and leaving them brings the composer back", async () => {
    const app = await openApp();
    for (const place of ["moved", "child"] as const) {
      await openChat(app, place);
      await expectBanner(app, t("chat.container.readOnlySubagentPromptBanner"));
    }
    await openChat(app, "project");
    expectWritable(app);
  });
});

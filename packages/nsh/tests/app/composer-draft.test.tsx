import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const PERMISSION = "id:composer-form-footer-permission";
const PROJECT = "id:composer-form-targets-selectors-project";

const probe = (app: App) => app.accessibility("id:probe-draft")?.name;

const openDraft = (params: Record<string, string> = {}) =>
  open("./composer-draft-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params } });

describe("the desktop draft composer", () => {
  test("the draft composer centers in the area above the bottom breathing room", async () => {
    const app = await openDraft();
    const surface = "id:composer-form-surface";
    await app.waitFor(surface);
    const top = app.layout(surface)?.y ?? 0;
    await app.setViewport(1280, 1000);
    await app.waitUntil(() => Math.abs((app.layout(surface)?.y ?? 0) - top - 94) <= 1);
  });

  test("its permission control cycles the draft's mode, as React's", async () => {
    const app = await openDraft();
    await app.waitFor(PERMISSION);
    expect(app.viewStyle(PERMISSION)?.opacity).toBe(1);
    expect(app.accessibility(PERMISSION)?.name).toBe(t("chat.chatInput.permissionMode.ask"));
    await app.press(PERMISSION);
    await app.waitUntil(() => probe(app) === "project:/work/app:auto");
    expect(app.accessibility(PERMISSION)?.name).toBe(t("chat.chatInput.permissionMode.auto"));
  });

  test("a new chat opened without a project stays in Chats beside an open project", async () => {
    const app = await openDraft({ case: "chats" });
    await app.waitFor(PROJECT);
    await app.wait(500);
    expect(probe(app)).toBe("chat:-:-");
    expect(app.count(`id:composer-form-targets-desktop >> label:${t("chat.chatInput.chooseProject")}`)).toBe(1);
  });

  test("Chat in its project picker stays picked", async () => {
    const app = await openDraft();
    await app.waitFor(PROJECT);
    await app.press(PROJECT);
    await app.waitFor(`${PROJECT}-popup`);
    await app.press(`${PROJECT}-command-openchamber:chats`);
    await app.waitUntil(() => probe(app) === "chat:-:-");
    await app.wait(500);
    expect(probe(app)).toBe("chat:-:-");
    expect(app.count(`id:composer-form-targets-desktop >> label:${t("chat.chatInput.chooseProject")}`)).toBe(1);
  });

  test("Chat stays picked after another project was picked first", async () => {
    const app = await openDraft();
    await app.waitFor(PROJECT);
    await app.press(PROJECT);
    await app.waitFor(`${PROJECT}-popup`);
    await app.press(`${PROJECT}-command-p2`);
    await app.waitUntil(() => probe(app) === "project:/work/other:-");
    await app.press(PROJECT);
    await app.waitFor(`${PROJECT}-popup`);
    await app.press(`${PROJECT}-command-openchamber:chats`);
    await app.waitUntil(() => probe(app) === "chat:-:-");
    await app.wait(500);
    expect(probe(app)).toBe("chat:-:-");
  });

  test("a draft shows its worktree's setup while it runs, also when the chat starts in a subfolder", async () => {
    const app = await openDraft();
    await app.waitFor("id:composer-form-surface");
    expect(app.shows("id:composer-worktree-setup")).toBe(false);
    await app.press("id:worktree-starts");
    await app.waitFor("id:composer-worktree-setup");
    expect(app.texts()).toContain(t("chat.worktreeSetup.running"));
    await app.press("id:worktree-ready");
    await app.waitUntil(() => !app.shows("id:composer-worktree-setup"));
  });
});

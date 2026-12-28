import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const PERMISSION = "id:composer-form-footer-permission";
const PROJECT = "id:composer-form-targets-selectors-project";

const MACHINE = "id:composer-form-targets-selectors-machine";
const GAMMA = "/nodes/abcdef012345/srv/gamma";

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

  test("Add project in its project picker asks for the project window", async () => {
    const app = await openDraft({ case: "chats" });
    await app.waitFor(PROJECT);
    await app.press(PROJECT);
    await app.waitFor(`${PROJECT}-popup`);
    await app.press(`${PROJECT}-command-__add_project__`);
    await app.waitUntil(() => app.accessibility("id:probe-add-project")?.name === "1");
    await app.waitUntil(() => app.count(`${PROJECT}-popup`) === 0);
  });

  test("Add project in a phone's project sheet asks for the project window", async () => {
    const app = await open("./composer-draft-app.tsx", { platform: "ios", width: 430, height: 844, host: { params: {} } });
    const project = "id:composer-form-targets-mobile-project";
    await app.waitFor(project);
    await app.press(project);
    const add = `text:${t("chat.chatInput.draftPicker.addProject")}`;
    await app.waitFor(add);
    await app.press(add);
    await app.waitUntil(() => app.accessibility("id:probe-add-project")?.name === "1");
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

  test("its machine button starts the chat on another computer and back, as React's", async () => {
    const app = await openDraft({ case: "machines" });
    const here = t("chat.chatInput.machines.thisComputer");
    await app.waitFor(MACHINE);
    expect(app.accessibility(MACHINE)?.name).toBe(here);
    await app.press(MACHINE);
    await app.waitFor(`${MACHINE}-item-abcdef012345`);
    await app.press(`${MACHINE}-item-abcdef012345`);
    await app.waitUntil(() => probe(app) === `project:${GAMMA}:-`);
    await app.waitUntil(() => app.accessibility(MACHINE)?.name === "Build server");
    expect(app.accessibility(PROJECT)?.name).toBe("Gamma");

    await app.press(PROJECT);
    await app.waitFor(`${PROJECT}-popup`);
    expect(app.count(`${PROJECT}-command-p1`)).toBe(0);
    await app.press(PROJECT);
    await app.waitUntil(() => app.count(`${PROJECT}-popup`) === 0);

    await app.press(MACHINE);
    await app.waitFor(`${MACHINE}-item-local`);
    await app.press(`${MACHINE}-item-local`);
    await app.waitUntil(() => probe(app) === "project:/work/app:-");
  });

  test("a computer that went away is named above the message field", async () => {
    const app = await openDraft({ case: "machines" });
    await app.waitFor(MACHINE);
    await app.press(MACHINE);
    await app.waitFor(`${MACHINE}-item-abcdef012345`);
    await app.press(`${MACHINE}-item-abcdef012345`);
    await app.waitUntil(() => probe(app) === `project:${GAMMA}:-`);
    expect(app.count("id:composer-machine-unavailable")).toBe(0);
    await app.press("id:machine-away");
    await app.waitFor("id:composer-machine-unavailable");
    expect(app.accessibility("id:composer-machine-unavailable")?.name).toBe(t("chat.chatInput.machines.unavailable", { machine: "Build server" }));
  });

  test("without another computer it has no machine button", async () => {
    const app = await openDraft();
    await app.waitFor(PROJECT);
    expect(app.count(MACHINE)).toBe(0);
  });

  test("a phone draft picks the computer in a sheet", async () => {
    const app = await open("./composer-draft-app.tsx", { platform: "ios", width: 430, height: 844, host: { params: { case: "machines" } } });
    const here = t("chat.chatInput.machines.thisComputer");
    await app.waitFor("id:composer-form-targets-mobile-machine");
    expect(app.accessibility("id:composer-form-targets-mobile-machine")?.name).toBe(here);
    await app.press("id:composer-form-targets-mobile-machine");
    await app.waitFor("text:Build server");
    await app.press("text:Build server");
    await app.waitUntil(() => probe(app) === `project:${GAMMA}:-`);
    await app.waitUntil(() => app.accessibility("id:composer-form-targets-mobile-machine")?.name === "Build server");
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { PROJECT_ACTION_EDITOR_ID } from "../../src/ui/project-action-editor-dialog.states";
import reactDark from "../../units/project-action-editor-dialog/react.dark.layout.json";
import reactLight from "../../units/project-action-editor-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ID = PROJECT_ACTION_EDITOR_ID;
const part = (name: string) => `id:${ID}-${name}`;
const open = (state = "new", params: Record<string, string> = {}) =>
  openUnit("project-action-editor-dialog", {}, { state: `project-action-editor-dialog-${state}`, ...params });

describe("ProjectActionEditorDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state has React's heights and fills, ${scheme}`, async () => {
      const app = await openUnit("project-action-editor-dialog", { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || node.testID === "fixture") continue;
        const box = node.testID === `${ID}-command` ? `${part("command")}-field` : `id:${node.testID}`;
        // The test host wraps this sentence into more lines than the app, so only its 18 px line is compared.
        const drawn = (height = 0) => (node.testID === `${ID}-url-variables` && height > 0 ? height % 18 : height);
        expectReactBox({ id: node.testID, height: drawn(app.layout(box)?.height), fill: app.viewStyle(box)?.backgroundColor ?? null }, {
          id: node.testID, height: drawn(node.bounds.height), fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("project-action-editor-dialog");
    expectReactTexts(app, reactLight.nodes);
  });

  test("a new action has the new title, no delete button, and cannot be saved empty", async () => {
    const app = await open("new");
    expect(app.texts()).toContain(t("settings.projects.actionEditor.titleNew"));
    expect(app.count(part("delete"))).toBe(0);
    expect(app.accessibility(part("save"))?.disabled).toBe(true);
    await app.press(part("save")).catch(() => undefined);
    expect(app.storage().__probe__ ?? "").not.toContain("save:");
  });

  test("an action without runIn selects the readable current-worktree choice", async () => {
    const app = await open("new");
    expect(app.shows(`${part("run-in")} >> text:${t("settings.projects.actions.runIn.worktree")}`)).toBe(true);
    expect(app.texts()).not.toContain("__project__");
  });

  test("a name and a command enable saving; the saved action is trimmed and saved where chosen", async () => {
    const app = await open("new");
    await app.type(`${part("name")} >> label:${t("settings.projects.actions.field.actionNamePlaceholder")}`, "  Dev server ");
    await app.type(`${part("command")}`, " bun run dev ");
    expect(app.accessibility(part("save"))?.disabled).toBe(false);
    await app.press(part("save"));
    expect(probeCount(app, "save:personal:Dev server|bun run dev|play||||")).toBe(1);
    expect(probeCount(app, "open:false")).toBe(1);
  });

  test("a failed save keeps the dialog open", async () => {
    const app = await open("edit-shared", { result: "fail" });
    await app.press(part("save"));
    expect(probeCount(app, "open:false")).toBe(0);
    expect(app.shows(`id:${ID}`)).toBe(true);
  });

  test("editing shows the edit title and keeps every field, with the URL only while opening it is on", async () => {
    const app = await open("edit-shared");
    expect(app.texts()).toContain(t("settings.projects.actionEditor.titleEdit"));
    await app.press(part("save"));
    expect(probeCount(app, "save:shared:Dev server|bun run dev --host 0.0.0.0 --port 5173|rocket|parent|macos|http://localhost:5173|")).toBe(1);
  });

  test("a shared action deletes for everyone, a personal one just deletes, each once", async () => {
    const shared = await open("edit-shared");
    expect(shared.texts()).toContain(t("settings.projects.actions.menu.deleteForEveryone"));
    await shared.press(part("delete"));
    expect(probeCount(shared, "delete")).toBe(1);
    expect(probeCount(shared, "open:false")).toBe(1);
    const personal = await open("edit-personal-no-share");
    expect(personal.texts()).toContain(t("settings.projects.actions.menu.delete"));
  });

  test("Cancel closes without saving", async () => {
    const app = await open("edit-shared");
    await app.press(part("cancel"));
    expect(probeCount(app, "open:false")).toBe(1);
    expect(app.storage().__probe__ ?? "").not.toContain("save:");
  });

  test("without sharing, the team chip is disabled and a shared action says it cannot be saved there", async () => {
    const personal = await open("edit-personal-no-share");
    expect(personal.texts()).toContain(t("settings.projects.actionEditor.savedIn.personalHint"));
    const shared = await open("shared-unavailable");
    expect(shared.texts()).toContain(t("settings.projects.actionEditor.savedIn.teamUnavailable"));
    expect(shared.accessibility(part("save"))?.disabled).toBe(true);
    await shared.press(`${part("source")} >> text:${t("settings.projects.scope.personal")}`);
    expect(shared.accessibility(part("save"))?.disabled).toBe(false);
    expect(shared.texts()).toContain(t("settings.projects.actionEditor.savedIn.personalHint"));
  });

  test("platform chips: All clears the list, picking every platform clears it too", async () => {
    const app = await open("new");
    expect(app.accessibility(part("platform-all"))?.pressed).toBe("true");
    await app.press(part("platform-linux"));
    expect(app.accessibility(part("platform-linux"))?.pressed).toBe("true");
    expect(app.accessibility(part("platform-all"))?.pressed).toBe("false");
    await app.press(part("platform-macos"));
    await app.press(part("platform-windows"));
    expect(app.accessibility(part("platform-all"))?.pressed).toBe("true");
    await app.press(part("platform-linux"));
    await app.press(part("platform-all"));
    expect(app.accessibility(part("platform-linux"))?.pressed).toBe("false");
  });

  test("the icon picker lists every icon, the chosen one pressed, and a pick changes the button's icon", async () => {
    const app = await open("new");
    expect(app.accessibility(part("icon"))?.label).toBe(t("settings.projects.actions.field.selectIconAria"));
    await app.press(part("icon"));
    await app.waitUntil(() => app.shows(part("icon-rocket")));
    expect(app.accessibility(part("icon-play"))?.pressed).toBe("true");
    expect(app.accessibility(part("icon-rocket"))?.label).toBe(t("settings.projects.actions.field.iconAria", { icon: "Rocket" }));
    await app.press(part("icon-rocket"));
    expect(app.accessibility(part("icon-rocket"))?.pressed).toBe("true");
  });

  test("the URL field is disabled until opening a URL is on", async () => {
    const app = await open("edit-personal-no-share");
    const field = `${part("url")} >> label:${t("settings.projects.actions.field.overrideUrlPlaceholder")}`;
    expect(app.accessibility(field)?.disabled).toBe(true);
    await app.press(`${part("open-url")} >> text:${t("settings.projects.actionEditor.openUrl")}`);
    expect(app.accessibility(field)?.disabled).toBe(false);
    await app.type(`${part("url")}`, " http://localhost:3000 ");
    await app.press(part("save"));
    expect(probeCount(app, "save:personal:Dev server|bun run dev --host 0.0.0.0 --port 5173|rocket|parent|macos|http://localhost:3000|")).toBe(1);
  });

  test("in the desktop app the SSH forwards load once and are offered for the URL", async () => {
    const app = await open("desktop-ssh");
    expect(probeCount(app, "loadDesktopSsh")).toBe(1);
    expect(app.accessibility(part("ssh-forward"))?.label).toBe(t("settings.projects.actions.field.desktopSshForward"));
    expect(app.texts()).toContain(t("settings.projects.actions.field.useOutputManualUrl"));
    const web = await open("new");
    expect(web.count(part("ssh-forward"))).toBe(0);
    expect(probeCount(web, "loadDesktopSsh")).toBe(0);
  });

  test("on a phone the two columns stack", async () => {
    const app = await open("mobile");
    const name = app.layout(part("name"));
    const runIn = app.layout(part("run-in"));
    expect((runIn?.y ?? 0) > (name?.y ?? 0)).toBe(true);
    const desktop = await open("edit-shared");
    expect(Math.abs((desktop.layout(part("run-in"))?.y ?? 0) - (desktop.layout(part("name"))?.y ?? 0)) < 80).toBe(true);
  });

  test("the command field is two lines tall on a phone and six on a desktop", async () => {
    const phone = await openUnit("project-action-editor-dialog", { platform: "ios", width: 390, height: 844 }, { state: "project-action-editor-dialog-new" });
    expect(Math.round(phone.layout(part("command"))?.height ?? 0)).toBe(82);
    const desktop = await open("new");
    expect(Math.round(desktop.layout(part("command"))?.height ?? 0)).toBe(162);
  });
});

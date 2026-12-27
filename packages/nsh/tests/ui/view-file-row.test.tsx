import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { viewFileRowStates } from "../../src/ui/view-file-row.states";
import reactDark from "../../units/view-file-row/react.dark.layout.json";
import reactLight from "../../units/view-file-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const byId = new Map(viewFileRowStates.map((state) => [state.id, state]));
const pathOf = (id: string) => byId.get(id)?.props.node.path ?? "";

describe("FileRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("view-file-row", { colorScheme: scheme });
      let compared = 0;
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith("view-file-row-")) continue;
        compared++;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("view-file-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("pressing a file selects it once and never toggles", async () => {
    const app = await openUnit("view-file-row");
    await app.press("id:view-file-row-file-row");
    expect(probeCount(app, `view-file-row-file:select:${pathOf("view-file-row-file")}`)).toBe(1);
    expect(probeCount(app, `view-file-row-file:toggle:${pathOf("view-file-row-file")}`)).toBe(0);
  });

  test("pressing a folder toggles it once and never selects it", async () => {
    const app = await openUnit("view-file-row");
    await app.press("id:view-file-row-folder-row");
    expect(probeCount(app, `view-file-row-folder:toggle:${pathOf("view-file-row-folder")}`)).toBe(1);
    expect(probeCount(app, `view-file-row-folder:select:${pathOf("view-file-row-folder")}`)).toBe(0);
  });

  test("each row is a button named by its file, the active one selected and a folder's expansion reported", async () => {
    const app = await openUnit("view-file-row");
    const file = app.accessibility("id:view-file-row-file-row");
    expect({ role: file?.role, name: file?.name, selected: file?.selected }).toEqual({ role: "button", name: "README.md", selected: false });
    expect(app.accessibility("id:view-file-row-active-row")?.selected).toBe(true);
    expect(app.accessibility("id:view-file-row-folder-open-row")?.expanded).toBe(true);
    expect(app.accessibility("id:view-file-row-folder-row")?.expanded).toBe(false);
  });

  test("deeper rows start further in, by React's indent", async () => {
    const app = await openUnit("view-file-row");
    const top = app.layout("id:view-file-row-folder-name");
    const nested = app.layout("id:view-file-row-folder-open-name");
    const frameTop = app.layout("id:view-file-row-folder-frame");
    const frameNested = app.layout("id:view-file-row-folder-open-frame");
    expect(top && nested && frameTop && frameNested ? nested.x - frameNested.x - (top.x - frameTop.x) : null).toBe(24);
  });

  test("a name wider than the pane widens its row, so the tree can scroll to its end", async () => {
    const app = await openUnit("view-file-row");
    const row = app.layout("id:view-file-row-long-name-row")!;
    const name = app.layout("id:view-file-row-long-name-name")!;
    expect(row.width).toBeGreaterThan(app.layout("id:view-file-row-long-name-frame")!.width);
    expect(name.x + name.width).toBeLessThanOrEqual(row.x + row.width);
  });

  test("the menu button is hidden with a fine pointer", async () => {
    const app = await openUnit("view-file-row");
    expect(app.count("id:view-file-row-file-more")).toBe(0);
  });

  test("a finger held on the menu button shows its hint until it lifts", async () => {
    const app = await openUnit("view-file-row", { platform: "ios", clock: {} });
    const hint = `text:${t("diffView.actions.moreActions")}`;
    expect(app.count(hint)).toBe(0);
    await app.dragAndHold("id:view-file-row-file-more", { x: 0 }, { hold: 1300 });
    expect(app.count(hint)).toBe(1);
    await app.drop();
    await app.clock?.runFor(300);
    expect(app.count(hint)).toBe(0);
    expect(app.count("id:view-file-row-file-menu-copy-path")).toBe(0);
  });

  test("a row without actions has no context menu entries to show", async () => {
    const app = await openUnit("view-file-row");
    expect(app.count("id:view-file-row-read-only-context-rename")).toBe(0);
    expect(app.count("id:view-file-row-read-only-more")).toBe(0);
  });

  test("a press on a folder flips its expansion and a press on a file makes it the active one", async () => {
    const app = await openUnit("view-file-row");
    await app.press("id:view-file-row-folder-row");
    expect(app.accessibility("id:view-file-row-folder-row")?.expanded).toBe(true);
    await app.press("id:view-file-row-folder-row");
    expect(app.accessibility("id:view-file-row-folder-row")?.expanded).toBe(false);
    await app.press("id:view-file-row-file-row");
    expect(app.accessibility("id:view-file-row-file-row")?.selected).toBe(true);
  });

  test("Return and Space on a focused row act as a press", async () => {
    const app = await openUnit("view-file-row");
    const path = pathOf("view-file-row-folder");
    for (let stop = 0; stop < 4; stop++) await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, `view-file-row-folder:toggle:${path}`)).toBe(1);
    await app.keyboard.press("space");
    expect(probeCount(app, `view-file-row-folder:toggle:${path}`)).toBe(2);
  });

  test("a row is one Tab stop, and Shift+F10 on it opens its menu", async () => {
    const app = await openUnit("view-file-row");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, `view-file-row-active:select:${pathOf("view-file-row-active")}`)).toBe(1);
    await app.keyboard.press("shift+f10");
    expect(app.texts()).toContain(t("sidebarFilesTree.menu.copyPath"));
  });

  test("a file's context menu renames, copies, saves, reveals and deletes it", async () => {
    const app = await openUnit("view-file-row");
    const state = "view-file-row-file";
    const path = pathOf(state);
    await app.rightClick(`id:${state}-row`);
    expect(probeCount(app, `${state}:rightClickMenuPath:${path}`)).toBe(1);
    expect(app.texts()).toContain(t("sidebarFilesTree.menu.copyPath"));
    expect(app.texts()).toContain(t("filesView.tree.menu.copyRelativePath"));
    expect(app.texts()).toContain(t("sidebarFilesTree.menu.save"));
    expect(app.count(`id:${state}-context-reveal`)).toBe(1);
    expect(app.count(`id:${state}-context-new-file`)).toBe(0);
    expect(app.count(`id:${state}-context-open-default`)).toBe(0);
    expect(app.accessibility(`id:${state}-context-rename`)?.role).toBe("menuitem");
    await app.press(`id:${state}-context-rename`);
    expect(probeCount(app, `${state}:dialog:rename:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-row`);
    await app.press(`id:${state}-context-download`);
    expect(probeCount(app, `${state}:download:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-row`);
    await app.press(`id:${state}-context-reveal`);
    expect(probeCount(app, `${state}:reveal:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-row`);
    await app.press(`id:${state}-context-delete`);
    expect(probeCount(app, `${state}:dialog:delete:${path}`)).toBe(1);
  });

  test("a folder's context menu creates and uploads into it and has no download", async () => {
    const app = await openUnit("view-file-row");
    const state = "view-file-row-folder";
    const path = pathOf(state);
    await app.rightClick(`id:${state}-row`);
    expect(app.count(`id:${state}-context-download`)).toBe(0);
    await app.press(`id:${state}-context-new-file`);
    expect(probeCount(app, `${state}:dialog:createFile:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-row`);
    await app.press(`id:${state}-context-new-folder`);
    expect(probeCount(app, `${state}:dialog:createFolder:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-row`);
    await app.press(`id:${state}-context-upload`);
    expect(probeCount(app, `${state}:pick:${path}`)).toBe(1);
  });

  test("in a browser the file is downloaded and cannot be revealed", async () => {
    const app = await openUnit("view-file-row");
    const state = "view-file-row-browser-client";
    await app.rightClick(`id:${state}-row`);
    expect(app.texts()).toContain(t("sidebarFilesTree.menu.download"));
    expect(app.count(`id:${state}-context-reveal`)).toBe(0);
  });

  test("on a phone layout a right click opens no context menu, and a folder without actions has none", async () => {
    const app = await openUnit("view-file-row");
    await app.rightClick("id:view-file-row-mobile-row");
    expect(app.count("id:view-file-row-mobile-context-copy-path")).toBe(0);
    expect(probeCount(app, `view-file-row-mobile:rightClickMenuPath:${pathOf("view-file-row-mobile")}`)).toBe(0);
    await app.rightClick("id:view-file-row-folder-read-only-row");
    expect(app.count("id:view-file-row-folder-read-only-context-copy-path")).toBe(0);
  });

  test("on the desktop a local file can be opened in its default app", async () => {
    const app = await openUnit("view-file-row", {}, { desktop: "true" });
    const state = "view-file-row-file";
    await app.rightClick(`id:${state}-row`);
    await app.press(`id:${state}-context-open-default`);
    expect(probeCount(app, `${state}:openDesktopPath:${pathOf(state)}`)).toBe(1);
  });

  test("Escape closes the context menu and clears its path", async () => {
    const app = await openUnit("view-file-row");
    const state = "view-file-row-file";
    await app.rightClick(`id:${state}-row`);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${state}-context-rename`, { state: "gone" });
    expect(probeCount(app, `${state}:rightClickMenuPath:none`)).toBe(1);
    expect(probeCount(app, `${state}:dialog:rename:${pathOf(state)}`)).toBe(0);
  });
});

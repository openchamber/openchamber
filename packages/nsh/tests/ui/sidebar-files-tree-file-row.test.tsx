import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { FILE_ROW_ROOT, sidebarFilesTreeFileRowStates } from "../../src/ui/sidebar-files-tree-file-row.states";
import reactDark from "../../units/sidebar-files-tree-file-row/react.dark.layout.json";
import reactLight from "../../units/sidebar-files-tree-file-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "sidebar-files-tree-file-row";
const id = (state: string) => `${UNIT}-${state}`;

describe("FileRow (sidebar files tree)", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every row and its button are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      let compared = 0;
      for (const testID of sidebarFilesTreeFileRowStates.flatMap((state) => [state.id, `${state.id}-button`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
        if (!expected) {
          expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
          testID, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("every row is a button named by its file", async () => {
    const app = await openUnit(UNIT);
    const node = app.accessibility(`id:${id("file")}-button`);
    expect(node?.role).toBe("button");
    expect(node?.name).toBe("package.json");
  });

  test("a press on a folder toggles it; on a file it previews it once", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${id("folder-closed")}-button`);
    expect(probeCount(app, `${id("folder-closed")}:onToggle:${FILE_ROW_ROOT}/packages/docs`)).toBe(1);
    await app.press(`id:${id("file")}-button`);
    expect(probeCount(app, `${id("file")}:onSelect:${FILE_ROW_ROOT}/packages/ui/package.json:preview`)).toBe(1);
    expect(probeCount(app, `${id("file")}:onSelect:${FILE_ROW_ROOT}/packages/ui/package.json:pin`)).toBe(0);
  });

  test("the drag source is dimmed to half", async () => {
    const app = await openUnit(UNIT);
    expect(app.viewStyle(`id:${id("drag-source")}-button`)?.opacity).toBe(0.5);
  });

  test("a read-only row offers no menu", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${id("read-only")}-menu-trigger`)).toBe(0);
  });

  test("Return and Space on a focused row act as a press", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${id("folder-closed")}-button`);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${id("folder-closed")}:onToggle:${FILE_ROW_ROOT}/packages/docs`)).toBe(2);
    await app.keyboard.press("space");
    expect(probeCount(app, `${id("folder-closed")}:onToggle:${FILE_ROW_ROOT}/packages/docs`)).toBe(3);
  });

  test("a file's context menu renames, copies, saves, reveals and deletes it", async () => {
    const app = await openUnit(UNIT);
    const state = id("file");
    const path = `${FILE_ROW_ROOT}/packages/ui/package.json`;
    await app.rightClick(`id:${state}-button`);
    expect(app.texts()).toContain(t("sidebarFilesTree.menu.rename"));
    expect(app.texts()).toContain(t("sidebarFilesTree.menu.copyPath"));
    expect(app.texts()).toContain(t("sidebarFilesTree.menu.save"));
    expect(app.texts()).toContain(t("common.revealPath.finder"));
    expect(app.count(`id:${state}-context-new-file`)).toBe(0);
    expect(app.count(`id:${state}-context-upload`)).toBe(0);
    expect(app.count(`id:${state}-context-guest-separator`)).toBe(0);
    expect(app.accessibility(`id:${state}-context-rename`)?.role).toBe("menuitem");
    await app.press(`id:${state}-context-rename`);
    expect(probeCount(app, `${state}:onOpenDialog:rename:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-button`);
    await app.press(`id:${state}-context-download`);
    expect(probeCount(app, `${state}:downloadFile:${path}`)).toBe(1);
    expect(probeCount(app, `${state}:downloadFrom:${FILE_ROW_ROOT}`)).toBe(1);
    await app.rightClick(`id:${state}-button`);
    await app.press(`id:${state}-context-reveal`);
    expect(probeCount(app, `${state}:onRevealPath:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-button`);
    await app.press(`id:${state}-context-delete`);
    expect(probeCount(app, `${state}:onOpenDialog:delete:${path}`)).toBe(1);
  });

  test("a folder's context menu creates and uploads into it and has no download", async () => {
    const app = await openUnit(UNIT);
    const state = id("folder-closed");
    const path = `${FILE_ROW_ROOT}/packages/docs`;
    await app.rightClick(`id:${state}-button`);
    expect(app.count(`id:${state}-context-download`)).toBe(0);
    expect(app.count(`id:${state}-context-open-in-default-app`)).toBe(0);
    await app.press(`id:${state}-context-new-file`);
    expect(probeCount(app, `${state}:onOpenDialog:createFile:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-button`);
    await app.press(`id:${state}-context-new-folder`);
    expect(probeCount(app, `${state}:onOpenDialog:createFolder:${path}`)).toBe(1);
    await app.rightClick(`id:${state}-button`);
    await app.press(`id:${state}-context-upload`);
    expect(probeCount(app, `${state}:onPickFiles:${path}`)).toBe(1);
  });

  test("in a browser the file is downloaded and cannot be revealed", async () => {
    const app = await openUnit(UNIT);
    const state = id("browser-client");
    await app.rightClick(`id:${state}-button`);
    expect(app.texts()).toContain(t("sidebarFilesTree.menu.download"));
    expect(app.count(`id:${state}-context-reveal`)).toBe(0);
    expect(app.count(`id:${state}-context-open-in-default-app`)).toBe(0);
  });

  test("a read-only folder has no context menu", async () => {
    const app = await openUnit(UNIT);
    await app.rightClick(`id:${id("folder-read-only")}-button`);
    expect(app.count(`id:${id("folder-read-only")}-context-copy-path`)).toBe(0);
  });

  test("on the desktop a local file can be opened in its default app", async () => {
    const app = await openUnit(UNIT, {}, { desktop: "true" });
    const state = id("file");
    await app.rightClick(`id:${state}-button`);
    await app.press(`id:${state}-context-open-in-default-app`);
    expect(probeCount(app, `${state}:openDesktopPath:${FILE_ROW_ROOT}/packages/ui/package.json`)).toBe(1);
  });

  test("Escape closes the context menu without running an item", async () => {
    const app = await openUnit(UNIT);
    const state = id("file");
    await app.rightClick(`id:${state}-button`);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${state}-context-rename`, { state: "gone" });
    expect(probeCount(app, `${state}:onOpenDialog:rename:${FILE_ROW_ROOT}/packages/ui/package.json`)).toBe(0);
  });

  test("a finger held on the menu button shows its hint over the row menu until it lifts, and opens no menu of its own", async () => {
    const app = await openUnit("sidebar-files-tree-file-row", { platform: "ios", clock: {} });
    const row = id("file"), hint = `text:${t("diffView.actions.moreActions")}`;
    await app.dragAndHold(`id:${row}-menu-trigger`, { x: 0 }, { hold: 1300 });
    expect(app.count(hint)).toBe(1);
    expect(app.count(`id:${row}-context-copy-path`)).toBe(1);
    await app.drop();
    await app.clock?.runFor(300);
    expect(app.count(hint)).toBe(0);
    expect(app.count(`id:${row}-menu-copy-path`)).toBe(0);
  });
});

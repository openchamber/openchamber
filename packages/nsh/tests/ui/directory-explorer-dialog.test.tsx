import { expectReactBox } from "../helpers/react-box";
import { expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/directory-explorer-dialog/react.dark.layout.json";
import reactLight from "../../units/directory-explorer-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = "directory-explorer-dialog-folder";
// React read its layout on a page 800 px high, and the dialog is at most 80% of the window.
const frame = { width: 840, height: 800 };
const part = (state: string, name: string) => `id:directory-explorer-dialog-${state}-${name}`;
const open = (state: string, width = frame.width) => openUnit("directory-explorer-dialog", { ...frame, width }, { state: `directory-explorer-dialog-${state}` });

describe("DirectoryExplorerDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("directory-explorer-dialog", { ...frame, colorScheme: scheme });
      await app.waitFor(`id:${ID}-row-0`);
      const nodes = react.nodes.filter((node: { testID?: string | null }) => node.testID?.startsWith(ID) && !node.testID.endsWith("-frame"));
      expect(nodes.length).toBeGreaterThan(0);
      expect(nodes.some((node: { testID?: string | null }) => node.testID === ID)).toBe(true);
      for (const node of nodes) {
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    // React read its layout on Linux, where the shortcut is Ctrl. The description is for screen readers alone.
    const app = await openUnit("directory-explorer-dialog", { ...frame, platform: "linux" });
    await app.waitFor(`id:${ID}-row-0`);
    expectReactTexts(app, reactLight.nodes, ["Close", t("directoryExplorerDialog.description")]);
  });

  test("it opens on the latest project's parent folder and marks the added project", async () => {
    const app = await openUnit("directory-explorer-dialog", frame);
    await app.waitFor(`id:${ID}-row-0`);
    const texts = app.texts();
    expect(texts).toContain("openchamber");
    expect(texts).toContain("website");
    expect(texts).toContain(t("directoryExplorerDialog.browse.addedBadge"));
    expect(app.count(`id:${ID}-row-3`)).toBe(0);
  });

  test("home lists its folders without hidden ones, and the toggle shows them", async () => {
    const app = await openUnit("directory-explorer-dialog", frame);
    await app.waitFor(`id:${ID}-row-0`);
    await app.press(`id:${ID}-place-~/`);
    await app.waitFor(`id:${ID}-row-2`);
    expect(app.texts()).not.toContain(".config");
    expect(app.texts()).not.toContain("notes.txt");
    await app.press(`id:${ID}-show-hidden`);
    await app.waitUntil(() => app.texts().includes(".config"));
  });

  test("pressing a folder browses into it, and the parent button comes back", async () => {
    const app = await openUnit("directory-explorer-dialog", frame);
    await app.waitFor(`id:${ID}-row-0`);
    await app.press(`id:${ID}-place-~/`);
    await app.waitUntil(() => app.texts().includes("Documents"));
    await app.press(`id:${ID}-row-2`);
    await app.waitUntil(() => app.texts().includes("openchamber"));
    await app.press(`id:${ID}-parent`);
    await app.waitUntil(() => app.texts().includes("Documents"));
  });

  test("the submit button names the folder it adds", async () => {
    const app = await openUnit("directory-explorer-dialog", frame);
    await app.waitFor(`id:${ID}-row-0`);
    expect(app.accessibility(`id:${ID}-submit`)?.name).toBe(t("directoryExplorerDialog.actions.addNamed", { name: "projects" }));
  });

  test("the clone place shows the remote URL field and a disabled submit without a URL", async () => {
    const app = await openUnit("directory-explorer-dialog", frame);
    await app.waitFor(`id:${ID}-row-0`);
    await app.press(`id:${ID}-place-clone`);
    await app.waitFor(`id:${ID}-clone-url`);
    expect(app.accessibility(`id:${ID}-submit`)?.disabled).toBe(true);
    expect(app.texts()).toContain(t("directoryExplorerDialog.clone.into"));
  });

  test("the places list home, the project folder and cloning, home is pressed after pressing it", async () => {
    const app = await openUnit("directory-explorer-dialog", frame);
    await app.waitFor(`id:${ID}-row-0`);
    expect(app.accessibility(`id:${ID}-place-~/projects/`)?.pressed).toBe("true");
    await app.press(`id:${ID}-place-~/`);
    await app.waitUntil(() => app.accessibility(`id:${ID}-place-~/`)?.pressed === "true");
  });

  test("path arrows and Space select a folder without editing the query, and the shortcut adds it", async () => {
    const app = await open("folder");
    const path = part("folder", "path");
    await app.waitFor(part("folder", "row-0"));
    await app.press(part("folder", "place-~/"));
    await app.waitUntil(() => app.accessibility(part("folder", "row-0"))?.name === "Desktop");
    expect(app.value(path)).toBe("~/");
    await app.keyboard.press("down");
    await app.keyboard.press("space");
    expect(app.value(path)).toBe("~/");
    expect(app.accessibility(part("folder", "submit"))?.name).toBe(t("directoryExplorerDialog.actions.addSelected", { count: 1 }));
    await app.keyboard.press("mod+enter");
    await app.waitUntil(() => probeCount(app, "add-many:/Users/demo/Documents") === 1);
  });

  test("Enter browses to the highlighted folder and the parent shortcut restores the list", async () => {
    const app = await open("folder");
    const path = part("folder", "path");
    await app.waitFor(part("folder", "row-0"));
    await app.press(part("folder", "place-~/"));
    await app.waitUntil(() => app.accessibility(part("folder", "row-0"))?.name === "Desktop");
    await app.keyboard.press("enter");
    expect(app.value(path)).toBe("~/Desktop/");
    await app.keyboard.press("mod+up");
    expect(app.value(path)).toBe("~/");
  });

  test("typing a new path in single-selection mode creates and reports that directory", async () => {
    const app = await open("single");
    const path = part("single", "path");
    await app.waitFor(part("single", "row-0"));
    await app.clear(path);
    await app.type(path, "~/projects/new folder");
    expect(app.value(path)).toBe("~/projects/new folder");
    await app.keyboard.press("mod+enter");
    await app.waitUntil(() => probeCount(app, "added:added-project:/Users/demo/projects/new folder") === 1);
    expect(probeCount(app, "create:/Users/demo/projects/new folder:true")).toBe(1);
  });

  test("a failed directory stays distinct from an empty directory and retries the same path", async () => {
    const app = await open("failure");
    const retry = part("failure", "retry");
    await app.waitFor(retry);
    expect(app.texts()).toContain(t("directoryExplorerDialog.browse.loadFailed"));
    expect(app.accessibility(part("failure", "submit"))?.disabled).toBe(true);
    await app.press(retry);
    await app.waitUntil(() => app.texts().includes("openchamber"));
    expect(probeCount(app, "list:/Users/demo/projects")).toBe(2);
    const empty = await open("empty");
    await empty.waitFor(part("empty", "empty"));
    expect(empty.texts()).toContain(t("directoryExplorerDialog.browse.empty"));
    const denied = await open("denied");
    await denied.waitFor(part("denied", "retry"));
    expect(denied.texts()).toContain(t("directoryExplorerDialog.browse.permissionDenied"));
  });

  test("loading, link target, editor restrictions, and the OpenCode directory list are visible in their own cases", async () => {
    const pending = await open("loading");
    await pending.waitUntil(() => pending.texts().includes(t("directoryExplorerDialog.browse.loading")));
    const link = await open("symlink");
    await link.waitUntil(() => link.texts().includes("shortcut"));
    expect(link.texts()).toContain(t("directoryExplorerDialog.browse.addedBadge"));
    const editor = await open("vscode");
    expect(editor.count(part("vscode", "place-clone"))).toBe(0);
    const opencode = await open("opencode-place");
    await opencode.press(part("opencode-place", "place-opencode"));
    expect(opencode.texts()).toContain("Imported from OpenCode");
    expect(opencode.count(part("opencode-place", "path"))).toBe(0);
  });

  test("Escape closes the dialog once", async () => {
    const app = await openUnit("directory-explorer-dialog", frame);
    await app.waitFor(`id:${ID}-row-0`);
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, "openChange:false") === 1);
  });
});

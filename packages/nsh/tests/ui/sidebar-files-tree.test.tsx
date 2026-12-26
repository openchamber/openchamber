import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { SIDEBAR_FILES_ERROR, SIDEBAR_FILES_SPACE, SIDEBAR_FILES_SPACE_FILE, sidebarFilesRowIds, sidebarFilesStateOf, sidebarFilesTreeStates } from "../../src/ui/sidebar-files-tree.states";
import reactDark from "../../units/sidebar-files-tree/react.dark.layout.json";
import reactLight from "../../units/sidebar-files-tree/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const open = (state: string) => openUnit("sidebar-files-tree", {}, { state });
const folder = (state: string) => `id:${state}-row-/repo/src-button`;
const nestedFile = (state: string) => `id:${state}-row-/repo/src/index.ts-button`;

describe("SidebarFilesTree", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the file tree matches React's row layout and texts in ${scheme}`, async () => {
      const app = await openUnit("sidebar-files-tree", { colorScheme: scheme });
      const ids = ["files-tree", "files-tree-header", ...sidebarFilesRowIds(sidebarFilesStateOf(null))];
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React measurement for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, height: expected.bounds.height, fill: expected.background });
      }
      expectReactTexts(app, react.nodes);
    });
  }

  test("each configured list state draws its tree, error or loading text", async () => {
    for (const state of sidebarFilesTreeStates) {
      const app = await open(state.id);
      expect(app.count(`id:${state.id}`)).toBe(1);
      if (state.search === "loading") await app.waitFor(`id:${state.id}-fallback-searching`);
      if (state.search === "empty") await app.waitFor(`id:${state.id}-fallback-empty`);
      if (state.search === "results") await app.waitFor(`id:${state.id}-fallback-result-0`);
      if (state.listing === "error" || state.listing === "child-error") expect(app.texts()).toContain(SIDEBAR_FILES_ERROR);
      if (state.listing === "loading" && !state.locale) expect(app.texts()).toContain(t("sidebarFilesTree.state.loading"));
      if (state.listing === "empty" || state.visible === false) expect(app.texts()).not.toContain("README.md");
    }
  });

  test("the folder button toggles its children and the search field filters the list", async () => {
    const app = await open("files-collapsed");
    const node = app.accessibility(folder("files-collapsed"));
    expect({ role: node?.role, name: node?.label, disabled: node?.disabled ?? false }).toEqual({ role: "button", name: "src", disabled: false });
    expect(app.count(nestedFile("files-collapsed"))).toBe(0);
    await app.press(folder("files-collapsed"));
    await app.waitFor(nestedFile("files-collapsed"));
    await app.press(folder("files-collapsed"));
    expect(app.count(nestedFile("files-collapsed"))).toBe(0);
    await app.type("id:files-collapsed-search-input", "no-matching-file");
    await app.waitFor("id:files-collapsed-fallback-empty");
    expect(app.texts()).toContain(t("mobile.files.search.empty"));
    expect(app.count(folder("files-collapsed"))).toBe(0);
  });

  test("a pressed folder keeps the keyboard: Enter closes it, Space opens it, Tab goes on to its first file", async () => {
    const app = await open("files-collapsed");
    await app.press(folder("files-collapsed"));
    await app.waitFor(nestedFile("files-collapsed"));
    await app.keyboard.press("enter");
    await app.waitFor(nestedFile("files-collapsed"), { state: "gone" });
    await app.keyboard.press("space");
    await app.waitFor(nestedFile("files-collapsed"));
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.storage()["panel-files"]?.includes("/repo/src/") === true);
  });

  test("a draft waiting for a space lists nothing, then opens the space file in the draft's panel", async () => {
    const app = await open("files-preparing");
    expect(app.texts()).toContain(t("spaces.draft.preparing"));
    expect(JSON.parse(app.storage().listed ?? "[]")).toEqual([]);
    await app.keyboard.press("ctrl+r");
    const file = `id:files-preparing-row-${SIDEBAR_FILES_SPACE_FILE}-button`;
    await app.waitFor(file);
    await app.waitUntil(() => app.storage().listed === JSON.stringify([SIDEBAR_FILES_SPACE]));
    expect(app.texts()).not.toContain("README.md");
    await app.press(file);
    await app.waitUntil(() => Boolean(app.storage()["panel-files"]));
    expect(JSON.parse(app.storage()["panel-files"])).toEqual({ project: [SIDEBAR_FILES_SPACE_FILE], space: [] });
  });
});

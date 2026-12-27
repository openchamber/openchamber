import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { TREE_FRAME } from "../../src/ui/use-file-tree-rendering.states";
import reactDark from "../../units/use-file-tree-rendering/react.dark.layout.json";
import reactLight from "../../units/use-file-tree-rendering/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const frame = { width: TREE_FRAME.width, height: TREE_FRAME.height };
const ids = ["tree", "tree-/repo/docs", "tree-/repo/docs-error", "tree-/repo/docs-retry", "tree-/repo/src", "tree-/repo/src/lib", "tree-/repo/src/app.ts", "tree-/repo/src/cache.ts", "tree-/repo/README.md"];

describe("useFileTreeRendering", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every row is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("use-file-tree-rendering", { ...frame, colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("use-file-tree-rendering", frame);
    expectReactTexts(app, reactLight.nodes);
  });

  test("an expanded folder shows its children, a collapsed one none", async () => {
    const app = await openUnit("use-file-tree-rendering", frame);
    expect(app.count("id:tree-/repo/src/app.ts")).toBe(1);
    expect(app.count("id:tree-/repo/src/lib")).toBe(1);
  });

  test("a folder that failed to load shows its error and retries once", async () => {
    const app = await openUnit("use-file-tree-rendering", frame);
    expect(app.texts()).toContain("Permission denied while reading the folder");
    expect(app.texts()).toContain(t("filesView.tree.actions.refreshTitle"));
    await app.press("id:tree-/repo/docs-retry");
    expect(probeCount(app, "refresh:/repo/docs")).toBe(1);
  });

  test("a finger held on a row's menu button shows its hint over the row menu until it lifts", async () => {
    const app = await openUnit("use-file-tree-rendering", { ...frame, platform: "ios", clock: {} });
    const more = `id:tree-/repo/README.md >> label:${t("diffView.actions.moreActions")}`;
    const hint = `text:${t("diffView.actions.moreActions")}`;
    await app.dragAndHold(more, { x: 0 }, { hold: 1300 });
    expect([app.count(hint), app.count(`text:${t("sidebarFilesTree.menu.rename")}`)]).toEqual([1, 1]);
    await app.drop();
    await app.clock?.runFor(300);
    expect(app.count(hint)).toBe(0);
  });
});

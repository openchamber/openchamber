import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { fileTreePanelCases, fileTreePanelCurrentDirectory, fileTreePanelResults, fileTreePanelRoot } from "../../src/ui/render-file-tree-panel.states";
import theme from "../../theme/themes/openchamber.theme.json";
import reactDark from "../../units/render-file-tree-panel/react.dark.layout.json";
import reactLight from "../../units/render-file-tree-panel/react.light.layout.json";
import { expectEnterKeepsCaret } from "../helpers/enter-keeps-caret";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "render-file-tree-panel";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });

type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("file tree panel", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`enabled panels and their toolbar controls match React in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const { id, enabled } of fileTreePanelCases()) {
        expect(app.count(`id:${id}-frame`)).toBe(1);
        if (!enabled) {
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        for (const key of [id, `${id}-new-file`, `${id}-search`]) {
          const row: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === key);
          expect(row).toBeDefined();
          expectReactBox({ id: key, height: app.layout(`id:${key}`)?.height }, { id: key, height: row?.bounds.height });
        }
        const row: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === id);
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: row?.background });
      }
      for (const part of ["searching-searching", "no-results-empty", "loading-loading"]) {
        const row: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => `id:${node.testID}` === target(part));
        expect(row?.text).toBeTruthy();
        expect(app.texts()).toContain(row?.text?.trim());
      }
    });
  }

  test("create and upload buttons send the right directory to their own action", async () => {
    const app = await openCase("tree");
    expect(app.accessibility(target("tree-search"))?.name).toBe(t("filesView.tree.search.placeholder"));
    // The browser gives a field its textbox role. Naming the role here as well wraps it in a second, unnamed textbox.
    expect(app.value(target("tree-search"))).toBe("");
    expect(app.accessibility(target("tree-search"))?.role).toBeUndefined();
    for (const [id, label] of [
      ["new-file", "filesView.tree.actions.newFileTitle"],
      ["new-folder", "filesView.tree.actions.newFolderTitle"],
      ["upload", "sidebarFilesTree.actions.uploadFilesTitle"],
      ["refresh", "filesView.tree.actions.refreshTitle"],
      ["gitignored", "filesView.tree.actions.showGitignored"],
    ] as const) {
      expect(app.accessibility(target(`tree-${id}`))?.role).toBe("button");
      expect(app.accessibility(target(`tree-${id}`))?.name).toBe(t(label));
    }
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${unit}-tree-createFile:directory:${fileTreePanelCurrentDirectory}`)).toBe(1);
    await app.press(target("tree-new-folder"));
    expect(probeCount(app, `${unit}-tree-createFolder:directory:${fileTreePanelCurrentDirectory}`)).toBe(1);
    await app.press(target("tree-upload"));
    expect(probeCount(app, `${unit}-tree-upload:${fileTreePanelRoot}`)).toBe(1);
    await app.press(target("tree-refresh"));
    expect(probeCount(app, `${unit}-tree-refresh`)).toBe(1);
    await app.press(target("tree-gitignored"));
    expect(probeCount(app, `${unit}-tree-gitignored:true`)).toBe(1);
    expect(app.accessibility(target("tree-gitignored"))?.pressed).toBe("true");
  });

  test("upload cannot be activated while busy or without a root", async () => {
    for (const part of ["upload-busy", "upload-no-root"]) {
      const app = await openCase(part);
      const selector = target(`${part}-upload`);
      expect(app.accessibility(selector)?.disabled).toBe(true);
      await app.press(selector);
      expect(probeCount(app, `${unit}-${part}-upload:${fileTreePanelRoot}`)).toBe(0);
      expect(probeCount(app, `${unit}-${part}-upload:null`)).toBe(0);
    }
    const app = await openCase("loading");
    expect(app.count(target("loading-upload"))).toBe(0);
  });

  test("clear removes the query and returns keyboard focus to search", async () => {
    const app = await openCase("results");
    expect(app.accessibility(target("results-clear"))?.name).toBe(t("filesView.tree.search.clearAria"));
    expect(app.accessibility(target("results-clear"))?.role).toBe("button");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.value(target("results-search"))).toBe("");
    expect(app.count(target("results-clear"))).toBe(0);
    expect(app.count(target("results-tree-child"))).toBe(1);
    expect(probeCount(app, `${unit}-results-query:`)).toBe(1);
    await app.keyboard.press("m");
    expect(app.value(target("results-search"))).toBe("m");
    expect(probeCount(app, `${unit}-results-query:m`)).toBe(1);
  });

  test("result buttons select the original file including its complete path", async () => {
    const app = await openCase("results");
    const first = target("results-result-0");
    const second = target("results-result-1");
    const [initial, next] = fileTreePanelResults;
    expect(app.accessibility(first)?.role).toBe("button");
    expect(app.accessibility(first)?.name).toBe(initial.relativePath);
    expect(app.accessibility(second)?.name).toBe(next.path);
    // The capture has no result rows. React gives the open file bg-interactive-selection (fileTreeRow.ts).
    const selectedColor = theme.cssVars.light["interactive-selection"];
    expectReactBox({ id: first, fill: app.viewStyle(first)?.backgroundColor ?? null }, { id: first, fill: selectedColor });
    expect(matchesReactColor(app.viewStyle(second)?.backgroundColor, selectedColor)).toBe(false);
    await app.press(second);
    expect(probeCount(app, `${unit}-results-selected:${next.path}`)).toBe(1);
    expectReactBox({ id: second, fill: app.viewStyle(second)?.backgroundColor ?? null }, { id: second, fill: selectedColor });
  });

  test("the retry button clears the error after the directory refresh", async () => {
    const app = await openCase("error");
    expect(app.count(target("error-error"))).toBe(1);
    expect(app.accessibility(target("error-retry"))?.name).toBe(t("filesView.tree.actions.refreshTitle"));
    await app.press(target("error-retry"));
    expect(probeCount(app, `${unit}-error-refresh`)).toBe(1);
    expect(app.count(target("error-error"))).toBe(0);
    expect(app.count(target("error-tree-child"))).toBe(1);
  });
});

test("Enter keeps the cursor in the file search", async () => {
  await expectEnterKeepsCaret(await openCase("tree"), target("tree-search"));
});

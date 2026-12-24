import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { mobileComparisonFileListStates } from "../../src/ui/mobile-comparison-file-list.states";
import reactDark from "../../units/mobile-comparison-file-list/react.dark.layout.json";
import reactLight from "../../units/mobile-comparison-file-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "mobile-comparison-file-list";

describe("MobileComparisonFileList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every list and row is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      let compared = 0;
      for (const id of mobileComparisonFileListStates.flatMap((state) => [state.id, ...state.files.slice(0, 5).map((file) => `${state.id}-row-${file.path}`)])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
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

  test("the list is named and each row says its change and path", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(`id:${UNIT}`)?.name).toBe("Changed files");
    const row = app.accessibility(`id:${UNIT}-row-packages/ui/src/old/RemovedFile.tsx`);
    expect(row?.role).toBe("button");
    expect(row?.name).toBe("Deleted file packages/ui/src/old/RemovedFile.tsx");
  });

  test("each row shows its status letter", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const letter of ["M", "A", "D", "R", "C"]) expect(texts).toContain(letter);
  });

  test("a press selects the file once", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${UNIT}-row-docs/copied.md`);
    expect(probeCount(app, `${UNIT}:onSelect:docs/copied.md`)).toBe(1);
  });

  test("rows are at least 44 points tall for touch", async () => {
    const app = await openUnit(UNIT);
    expect(app.layout(`id:${UNIT}-row-docs/copied.md`)?.height).toBeGreaterThanOrEqual(44);
  });

  test("an unknown status reads as modified", async () => {
    const app = await openUnit(UNIT);
    const row = app.accessibility("id:mobile-comparison-file-list-other-status-row-packages/ui/src/typechange.ts");
    expect(row?.name?.startsWith(t("diffView.change.modified"))).toBe(true);
    expect(app.texts()).toContain("T");
  });

  test("each change names its kind: new, deleted, renamed, copied, modified", async () => {
    const app = await openUnit(UNIT);
    const name = (path: string) => app.accessibility(`id:${UNIT}-row-${path}`)?.name ?? "";
    expect(name("packages/nsh/src/ui/mobile-comparison-file-list.tsx").startsWith(t("diffView.change.new"))).toBe(true);
    expect(name("packages/ui/src/apps/Renamed.tsx").startsWith(t("diffView.change.renamed"))).toBe(true);
    expect(name("docs/copied.md").startsWith(t("diffView.change.copied"))).toBe(true);
    expect(name("packages/ui/src/apps/MobileComparisonFileList.tsx").startsWith(t("diffView.change.modified"))).toBe(true);
  });

  test("Return and Space on a focused row select it", async () => {
    const app = await openUnit(UNIT);
    // app.press leaves the focus where it was, so Tab goes to the fifth row.
    for (let row = 0; row < 5; row += 1) await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, `${UNIT}:onSelect:docs/copied.md`)).toBe(1);
    await app.keyboard.press("space");
    expect(probeCount(app, `${UNIT}:onSelect:docs/copied.md`)).toBe(2);
  });

  test("an empty comparison draws its scroll area without rows, over a list of no height as in React", async () => {
    const app = await openUnit(UNIT);
    const list = "mobile-comparison-file-list-empty";
    const react = reactLight.nodes.find((node: { testID: string | null }) => node.testID === list);
    expect(react?.bounds.height).toBe(0);
    expect(app.layout(`id:${list}`)?.height ?? 0).toBe(0);
    expect(app.layout(`id:${list}-scroll`)?.height).toBe(120);
    expect(app.count(`id:${list}-scroll >> role:button`)).toBe(0);
    expect(app.count(`id:${list}-scroll >> text:*`)).toBe(0);
  });

  test("a long list scrolls and its later rows still select", async () => {
    const app = await openUnit(UNIT);
    await app.scroll("id:mobile-comparison-file-list-scrolling", 600);
    const path = "packages/ui/src/generated/file-20.ts";
    await app.press(`id:mobile-comparison-file-list-scrolling-row-${path}`);
    expect(probeCount(app, `mobile-comparison-file-list-scrolling:onSelect:${path}`)).toBe(1);
  });
});

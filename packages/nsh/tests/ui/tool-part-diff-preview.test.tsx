import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { toolPartDiffPreviewStates } from "../../src/ui/tool-part-diff-preview.states";
import reactDark from "../../units/tool-part-diff-preview/react.dark.layout.json";
import reactLight from "../../units/tool-part-diff-preview/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "tool-part-diff-preview";
const separator = `id:${unit}-gaps-row-3-separator`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`matches React's visible preview, row, and fallback heights and fills in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    const states = toolPartDiffPreviewStates.flat();
    const ids = new Set(reference.nodes.map((node: { testID: string }) => node.testID));
    for (const { id, props } of states) {
      expect(ids.has(`${id}-frame`)).toBe(true);
      expect(ids.has(id)).toBe(true);
      const layout = props.patchDiff?.layouts[props.diffViewMode];
      if (!layout) {
        expect(ids.has(`${id}-fallback`)).toBe(true);
        continue;
      }
      expect(ids.has(`${id}-renderer`)).toBe(true);
      for (const [rowIndex, row] of layout.rows.entries()) {
        const rowId = `${id}-row-${rowIndex + 1}`;
        if (row.kind === "separator") {
          expect(ids.has(`${rowId}-separator`)).toBe(true);
          continue;
        }
        for (const column of layout.columns) {
          expect(ids.has(`${rowId}-${column}-number`)).toBe(true);
          expect(ids.has(`${rowId}-${column}-code`)).toBe(true);
        }
      }
    }

    const texts = app.texts();
    for (const node of reference.nodes) {
      const selector = `id:${node.testID}`;
      expect({ id: node.testID, count: app.count(selector) }).toEqual({ id: node.testID, count: 1 });
      expectReactBox({ id: node.testID, height: app.layout(selector)?.height }, {
        id: node.testID,
        height: node.bounds.height,
      });
      expect({ id: node.testID, fill: app.viewStyle(selector)?.backgroundColor ?? null }).toEqual({
        id: node.testID,
        fill: node.background,
      });
      if (node.text?.trim()) expect(texts).toContain(node.text);
    }
  });

  test(`the omission label changes on hover but has no expand action in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    await app.waitFor(separator);
    const idle = app.spanStyle(separator).color;
    expect(app.accessibility(separator)?.role).not.toBe("button");
    await app.hover(separator);
    expect(app.spanStyle(separator).color).not.toBe(idle);
    expect(app.texts()).toContain("10 unmodified lines");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(app.texts()).toContain("10 unmodified lines");
    await app.hover(`id:${unit}-split-frame`);
    expect(app.spanStyle(separator).color).toBe(idle);
  });
}

test("ignores an obsolete rich result and shows the replacement patch when it arrives", async () => {
  const app = await openUnit(unit, {}, { case: "recovery" });
  const id = `id:${unit}-recovery`;
  expect(app.texts()).toContain("Unexpected patch output for options.txt");
  expect(app.shows(`${id}-renderer`)).toBe(false);
  await app.host.send("tool-part-diff-preview:replace");
  expect(app.shows(`${id}-fallback`)).toBe(false);
  expect(app.texts()).not.toContain("Unexpected patch output for options.txt");
  expect(app.texts()).toContain("color = blue");
  // React: 8 px top + 4 rows x 27 px line height + 0 px bottom with the captured 8 px scrollbar gutter.
  expect(app.layout(`${id}-renderer`)?.height).toBe(116);
});

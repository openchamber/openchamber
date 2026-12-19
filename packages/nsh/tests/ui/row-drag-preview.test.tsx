import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { rowDragPreviewStates } from "../../src/ui/row-drag-preview.states";
import reactDark from "../../units/row-drag-preview/react.dark.layout.json";
import reactLight from "../../units/row-drag-preview/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

function referenceNode(nodes: readonly ReferenceNode[], id: string): ReferenceNode {
  const node = nodes.find((entry) => entry.testID === id);
  if (!node) throw new Error(`React fixture did not draw ${id}`);
  return node;
}

describe("RowDragPreview", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws the preview, copy and tint with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("row-drag-preview", { colorScheme: scheme });
      for (const { id } of rowDragPreviewStates) {
        for (const part of [id, `${id}-copy`, `${id}-tint`]) {
          const expected = referenceNode(react.nodes, part);
          const selector = `id:${part}`;
          expectReactBox({ id: part, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: part, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("shows each copy's text without exposing it to assistive technologies", async () => {
    const app = await openUnit("row-drag-preview");
    const expectedTexts = rowDragPreviewStates.flatMap(({ id, copy }) => {
      if (copy === null) return [];
      const label = referenceNode(reactLight.nodes, `${id}-label`);
      if (!label.text) throw new Error(`React fixture did not draw text for ${id}`);
      return [label.text];
    });
    expect(app.texts()).toEqual(expectedTexts);
    const accessibility = JSON.stringify(app.accessibility());
    for (const text of expectedTexts) expect(accessibility).not.toContain(text);
  });

  test("keeps the copied row's leading mark at the start in either direction", async () => {
    const app = await openUnit("row-drag-preview");
    for (const { id, direction, width, copy } of rowDragPreviewStates) {
      if (copy === null) continue;
      const preview = app.layout(`id:${id}`);
      const mark = app.layout(`id:${id}-mark`);
      if (!preview || !mark) throw new Error(`Missing preview or mark for ${id}`);
      expect(mark.x - preview.x).toBe(direction === "rtl" ? width - 16 : 8);
    }
  });
});

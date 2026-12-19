import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { diffPreviewStates } from "../../src/ui/tool-row-diff-preview.states";
import reactDark from "../../units/tool-row-diff-preview/react.dark.layout.json";
import reactLight from "../../units/tool-row-diff-preview/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const rawIds = [diffPreviewStates.pending, diffPreviewStates.oversized].map(({ id }) => `${id}-raw`);
const layoutIds = [...Object.values(diffPreviewStates).map(({ id }) => id), ...rawIds];

describe("DiffPreview", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the height, fill and raw patch text of every state in ${scheme}`, async () => {
      const app = await openUnit("tool-row-diff-preview", { colorScheme: scheme });
      const nodes: readonly ReferenceNode[] = reference.nodes;
      for (const id of layoutIds) {
        const expected = nodes.find((node) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        const selector = `id:${id}`;
        expectReactBox({
          id,
          height: app.layout(selector)?.height,
          fill: app.viewStyle(selector)?.backgroundColor ?? null,
        }, { id, height: expected.bounds.height, fill: expected.background });
        if (expected.text) expect(app.texts()).toContain(expected.text);
      }
    });
  }

  test("keeps the raw patch while the visual preview is pending and truncates an oversized patch", async () => {
    const app = await openUnit("tool-row-diff-preview");
    expect(app.texts()).toContain(diffPreviewStates.pending.props.diff);
    expect(app.texts()).toContain("+kept from the oversized patch\n…");
    expect(app.texts()).not.toContain(diffPreviewStates.oversized.props.diff);
    expect(app.count(`id:${diffPreviewStates.pending.id}-raw`)).toBe(1);
    expect(app.count(`id:${diffPreviewStates.oversized.id}-raw`)).toBe(1);
  });

  test("passes both layouts and patch lines to the visual renderer, which handles invalid patches", async () => {
    const app = await openUnit("tool-row-diff-preview");
    const { unified, split, empty, error } = diffPreviewStates;
    const unifiedLayout = app.layout(`id:${unified.id}`);
    const splitLayout = app.layout(`id:${split.id}`);
    if (!unifiedLayout || !splitLayout) throw new Error("Missing a visual diff");
    expect(unifiedLayout.height).toBeGreaterThan(splitLayout.height);
    for (const { id } of [unified, split]) {
      expect(app.count(`id:${id}-raw`)).toBe(0);
      expect(app.shows(`id:${id} >> text:/old setting/`)).toBe(true);
      expect(app.shows(`id:${id} >> text:/new setting/`)).toBe(true);
    }
    expect(app.count(`id:${empty.id}-raw`)).toBe(0);
    expect(app.shows(`id:${diffPreviewStates.rtl.id} >> text:/تم حفظ الإعدادات الجديدة/`)).toBe(true);
    expect(app.texts()).toContain(error.props.diff);
  });
});

import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { virtualizedCodeBlockEnd, virtualizedCodeBlockStates } from "../../src/ui/virtualized-code-block.states";
import interactions from "../../units/virtualized-code-block/interactions.json";
import reactDark from "../../units/virtualized-code-block/react.dark.layout.json";
import reactLight from "../../units/virtualized-code-block/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { matchesReactHeight } from "../helpers/react-box";
import { expectReferenceBoxes } from "../helpers/react-reference";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const UNIT = "virtualized-code-block";
const VIRTUAL = `id:${UNIT}-virtual`;
const TAIL = `id:${virtualizedCodeBlockEnd}`;
const WRAPPED = `${UNIT}-narrow`;
const WRAPPED_ROW = `${WRAPPED}-row-0`;
const AROUND_WRAPPED = [`${WRAPPED_ROW}-number`, `${WRAPPED}-viewport`, WRAPPED, `${WRAPPED}-frame`];

async function play(app: App, index: number) {
  for (const step of interactions[index].steps) {
    if (step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("VirtualizedCodeBlock", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`frames and rows match React's heights, fills and text, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id, props } of virtualizedCodeBlockStates) {
        const node = react.nodes.find((node: { testID: string }) => node.testID === id);
        expect(node).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(node?.bounds.height === 0 ? 0 : 1);
        if (props.lines.length) {
          expect(react.nodes.some((node: { testID: string }) => node.testID === `${id}-row-0`)).toBe(true);
        }
      }
      const wrapped = [WRAPPED_ROW, ...AROUND_WRAPPED];
      const undrawn = react.nodes.flatMap((node: (typeof react.nodes)[number]) => node.bounds.height === 0 ? [node.testID] : []);
      expect(undrawn).toEqual([`${UNIT}-empty-frame`, `${UNIT}-empty`, `${UNIT}-empty-viewport`]);
      for (const id of undrawn) expect(app.layout(`id:${id}`)?.height ?? 0).toBe(0);
      expectReferenceBoxes(app, react, [...wrapped, ...undrawn]);
      const difference = expectReactHeightAroundLines(app, react.nodes, WRAPPED_ROW, { lines: [18] });
      for (const id of AROUND_WRAPPED) expectReactHeightAroundLines(app, react.nodes, id, { inside: [difference] });
      const parts = react.nodes.filter((node: { testID: string }) => wrapped.includes(node.testID));
      expect(parts.length).toBe(wrapped.length);
      expectReferenceBoxes(app, {
        nodes: parts.map((node: (typeof parts)[number]) => ({
          ...node, bounds: { ...node.bounds, height: node.bounds.height + difference },
        })),
      });
      const texts = app.texts();
      const expected = react.nodes.flatMap((node: { testID: string; text: string | null }) =>
        node.text && app.layout(`id:${node.testID}`)?.clipped === false ? [node.text] : []);
      expect(expected).toContain("// Rendered: <a> & <b>");
      for (const text of expected) expect(texts).toContain(text);
      const highlighted = react.nodes.find((node: { testID: string }) => node.testID === `${UNIT}-highlighted-row-0`);
      expect(app.spanStyle(`id:${UNIT}-highlighted-row-0 >> text:/Rendered:/`).color).toBe(highlighted?.color);
    });
  }

  test("retains the gutter for missing and info numbers and removes it when numbers are disabled", async () => {
    const app = await openUnit(UNIT);
    const base = `id:${UNIT}-base`;
    const first = app.layout(`${base}-row-0-number`);
    expect(first?.width).toBe(40);
    expect(app.layout(`${base}-row-1`)?.height).toBe(24);
    expect(app.layout(`${base}-row-1-number`)?.width).toBe(first?.width);
    expect(app.layout(`${base}-row-2-number`)?.width).toBe(first?.width);
    expect(app.texts()).not.toContain("99");
    expect(app.count(`id:${UNIT}-unnumbered-row-0-number`)).toBe(0);
    const empty = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${UNIT}-empty`);
    expect(empty?.bounds.height).toBe(0);
    expect(matchesReactHeight(app.layout(`id:${UNIT}-empty`)?.height, empty?.bounds.height)).toBe(true);
  });

  test("windows only above 80 lines and reaches the last line by scrolling", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${UNIT}-before-threshold-row-78`)).toBe(1);
    expect(app.count(`id:${UNIT}-at-threshold-row-79`)).toBe(1);
    expect(app.count(`${VIRTUAL}-row-0`)).toBe(1);
    expect(app.count(TAIL)).toBe(0);
    await app.scroll(`${VIRTUAL}-viewport`, 4000);
    await app.waitFor(TAIL);
    expect(app.count(`${VIRTUAL}-row-0`)).toBe(0);
    expect(app.layout(TAIL)?.clipped).toBe(false);
    expect(app.texts()).toContain("item_81");
  });

  test("Tab focuses the overflowing block and End scrolls to the final line", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(TAIL)).toBe(0);
    await play(app, 0);
    await app.waitUntil(() => app.layout(TAIL)?.clipped === false);
    expect(app.count(`${VIRTUAL}-row-0`)).toBe(0);
    await app.keyboard.press("home");
    await app.waitUntil(() => app.layout(`${VIRTUAL}-row-0`)?.clipped === false);
    expect(app.count(TAIL)).toBe(0);
  });

  test("ArrowRight moves both code lines and their gutters in the same viewport", async () => {
    const app = await openUnit(UNIT);
    const first = `id:${UNIT}-wide-line-row-0`;
    const second = `id:${UNIT}-wide-line-row-1`;
    const initial = app.layout(first)?.x;
    expect(initial).toBeDefined();
    await play(app, 1);
    await app.waitUntil(() => app.layout(first)?.x === (initial ?? 0) - 40);
    expect(app.layout(second)?.x).toBe(app.layout(first)?.x);
    expect(app.layout(`${first}-number`)?.x).toBe(app.layout(first)?.x);
  });
});

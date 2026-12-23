import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { blockLineStates } from "../../src/ui/block-line.states";
import interactions from "../../units/block-line/interactions.json";
import reactDark from "../../units/block-line/react.dark.layout.json";
import reactLight from "../../units/block-line/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const selector = (id: string) => `id:${id}`;

describe("BlockLine and BlockBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's visible boxes, height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("block-line", { colorScheme: scheme });
      const nodes: readonly ReferenceNode[] = react.nodes;
      const check = (id: string) => {
        const node = nodes.find((entry) => entry.testID === id);
        if (!node) throw new Error(`Missing React layout for ${id}`);
        const at = selector(id);
        expect(app.count(at)).toBe(1);
        expectReactBox({ id: node?.testID, height: app.layout(at)?.height }, { id: node?.testID, height: node.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(at)?.backgroundColor ?? null }, { id, fill: node.background });
      };

      for (const state of blockLineStates) {
        const { id } = state;
        check(`${id}-frame`);
        if (state.kind === "details") {
          check(`${id}-summary`);
          check(`${id}-label`);
          if (!state.initiallyOpen) {
            for (const part of ["panel", "strip", "stroke", "text"]) {
              const child = `${id}-${part}`;
              expect(nodes.some((entry) => entry.testID === child)).toBe(false);
              expect(app.count(selector(child))).toBe(0);
            }
            continue;
          }
          check(`${id}-panel`);
          check(`${id}-text`);
        }
        if (state.kind === "body") {
          check(`${id}-body`);
          if (state.text !== "") check(`${id}-text`);
        }
        check(`${id}-strip`);
        check(`${id}-stroke`);
        expect(app.accessibility(selector(`${id}-strip`))).toBe(null);
      }

      const texts = nodes.flatMap(({ text }) => text ? [text] : []);
      expect(texts.length).toBeGreaterThan(0);
      expect(app.texts()).toEqual(texts);
    });
  }

  test("positions a 1 pt stroke inside a 12 pt hit strip, with each offset applied once", async () => {
    const app = await openUnit("block-line");
    for (const state of blockLineStates) {
      if (state.kind !== "line") continue;
      const { id, direction, topOffset = 0, bottomOffset = 0 } = state;
      const frame = app.layout(selector(`${id}-frame`));
      if (!frame) throw new Error(`Missing frame for ${id}`);
      const x = direction === "rtl" ? frame.x + frame.width - 6 : frame.x - 6;
      const y = frame.y + topOffset;
      const height = frame.height - topOffset - bottomOffset;
      expect(app.layout(selector(`${id}-strip`))).toMatchObject({ x, y, width: 12, height });
      expect(app.layout(selector(`${id}-stroke`))).toMatchObject({
        x: x + (direction === "rtl" ? 5 : 6), y, width: 1, height,
      });
    }
  });

  test("BlockBody applies its insets and style to the line and children", async () => {
    const app = await openUnit("block-line");
    const frame = app.layout("id:block-line-body-frame");
    const body = app.layout("id:block-line-body-body");
    const text = app.layout("id:block-line-body-text");
    if (!frame || !body || !text) throw new Error("Missing BlockBody layout");
    expect(body.x - frame.x).toBe(8);
    expect(text.x - body.x).toBe(12);
    expect(text.y - body.y).toBe(4);
    expect(body.height - text.height).toBe(12);
    expect(app.viewStyle("id:block-line-body-text")?.effectiveOpacity).toBe(0.5);
    expect(app.viewStyle("id:block-line-body-stroke")?.effectiveOpacity).toBe(0.5);
    expect(app.layout("id:block-line-body-empty-body")?.height).toBe(12);
  });

  test("the transparent part of the strip also handles a press", async () => {
    const app = await openUnit("block-line");
    await app.press("id:block-line-offsets-strip", { position: { x: 8, y: 8 } });
    expect(app.shows("id:block-line-offsets-strip")).toBe(false);
    expect(probeCount(app, "block-line-offsets:toggle")).toBe(1);
    expect(probeCount(app, "block-line-offsets:parent")).toBe(0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("block-line");
      const summary = selector(`${from}-summary`);
      const state = blockLineStates.find((entry) => entry.id === from);
      if (!state) throw new Error(`Missing starting state for ${id}`);
      if (state.kind === "details") {
        expect(app.accessibility(summary)).toMatchObject({
          role: "button", name: state.summary, expanded: state.initiallyOpen,
        });
      }

      for (const step of steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      if (state.kind === "details") {
        const focusOnly = id === "block-line-details-focused";
        const expanded = focusOnly || id === "block-line-details-opened-by-summary" || id === "block-line-details-reopened-by-space";
        expect(app.accessibility(summary)?.expanded).toBe(expanded);
        expect(app.shows(selector(`${from}-text`))).toBe(expanded);
        expect(app.shows(selector(`${from}-strip`))).toBe(expanded);
        expect(probeCount(app, `${from}:open`)).toBe(expanded && !focusOnly ? 1 : 0);
        expect(probeCount(app, `${from}:close`)).toBe(state.initiallyOpen && !focusOnly ? 1 : 0);
        if (focusOnly) expect(app.viewStyle(summary)?.backgroundColor ?? null).not.toBe(null);
        const other = blockLineStates.find((entry) => entry.kind === "details" && entry.id !== from);
        if (other?.kind !== "details") throw new Error("Missing sibling disclosure");
        expect(app.accessibility(selector(`${other.id}-summary`))?.expanded).toBe(other.initiallyOpen);
      } else {
        const toggles = state.kind === "body" || state.toggle === true;
        expect(app.shows(selector(`${from}-strip`))).toBe(!toggles);
        expect(probeCount(app, `${from}:toggle`)).toBe(toggles ? 1 : 0);
        expect(probeCount(app, `${from}:parent`)).toBe(0);
        if (state.kind === "body") expect(app.shows(selector(`${from}-text`))).toBe(false);
      }
    });
  }
});

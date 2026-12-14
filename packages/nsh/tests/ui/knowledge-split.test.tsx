import { describe, expect, test } from "nsh/test";

import { knowledgeSplitStates } from "../../src/ui/knowledge-split.states";
import reactDark from "../../units/knowledge-split/react.dark.layout.json";
import reactLight from "../../units/knowledge-split/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

describe("KnowledgeSplit", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`both panes, their content and their hints match React (${scheme})`, async () => {
      const app = await openUnit("knowledge-split", { colorScheme: scheme });
      for (const { id, width, direction, props } of knowledgeSplitStates) {
        const content = props.detail === null ? `${id}-hint` : `${id}-entry`;
        const ids = [id, `${id}-frame`, `${id}-list`, `${id}-scroll`, `${id}-detail`, content];
        for (const testID of [...ids, ...props.list.map((_, index) => `${id}-row-${index}`)]) {
          expect(react.nodes.some((node: { testID: string | null }) => node.testID === testID)).toBe(true);
        }
        expect(app.count(`id:${id}-${props.detail === null ? "entry" : "hint"}`)).toBe(0);
        const list = app.layout(`id:${id}-list`)!;
        const detail = app.layout(`id:${id}-detail`)!;
        expect(list.width).toBe(380);
        expect(list.width + detail.width).toBe(width);
        expect(direction === "rtl" ? detail.x + detail.width : list.x + list.width)
          .toBe(direction === "rtl" ? list.x : detail.x);
      }
      expectReferenceBoxes(app, react);
      const texts = app.texts();
      for (const { id, props } of knowledgeSplitStates) {
        const content = props.detail === null ? `${id}-hint` : `${id}-entry`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === content)?.text;
        expect(expected).toBeTruthy();
        expect(texts).toContain(expected);
      }
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("scrolls to the last list row while the open entry stays in place", async () => {
    const app = await openUnit("knowledge-split");
    const scroller = "id:knowledge-split-open-scroll";
    const lastRow = "id:knowledge-split-open-row-7";
    const entry = "id:knowledge-split-open-entry";
    const at = app.layout(entry);
    expect(at).not.toBeNull();
    expect(app.layout(lastRow)?.clipped).not.toBe(false);
    await app.scroll(scroller, 240);
    await app.waitUntil(() => app.layout(lastRow)?.clipped === false);
    expect(app.layout(entry)).toEqual(at);
  });
});

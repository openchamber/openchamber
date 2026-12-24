import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { formMarkdownStates, verbatimQuestion } from "../../src/ui/form-markdown.states";
import reactDark from "../../units/form-markdown/react.dark.layout.json";
import reactLight from "../../units/form-markdown/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const LINE = 20;

describe("FormMarkdown", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("form-markdown", { colorScheme: scheme });
      for (const { id, pending } of formMarkdownStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React fixture state: ${id}`);
        if (isEmptyInBoth(app, id, expected)) continue;
        const selector = `id:${id}`;
        expectReactHeightAroundLines(app, react.nodes, id, { lines: pending ? [] : [LINE] });
        expectReactBox({ id, count: app.count(selector), fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id, count: 1, fill: expected.background,
        });
      }
    });

    test(`preserves the pending meta and micro typography and caller classes, ${scheme}`, async () => {
      const app = await openUnit("form-markdown", { colorScheme: scheme });
      for (const [size, label, fontSize, lineHeight, fontWeight] of [
        ["meta", "Meta", 12.5, 18, 500],
        ["micro", "Micro", 12, 17, 400],
      ] as const) {
        const id = `form-markdown-pending-${size}`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected?.color) throw new Error(`Missing React fallback text color: ${id}`);
        expect(app.spanStyle(`id:${id} >> text:${label}`)).toMatchObject({
          color: expected.color,
          fontSize,
          lineHeight,
          fontWeight,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("form-markdown");
    const texts = app.texts();
    for (const { id, props } of formMarkdownStates) {
      if (!props.content) continue;
      const expected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === id);
      if (!expected?.text) throw new Error(`Missing React text: ${id}`);
      expect(texts).toContain(expected.text);
    }
  });

  test("keeps the pending question verbatim, including markdown syntax and whitespace", async () => {
    const app = await openUnit("form-markdown");
    expect(app.texts()).toContain(verbatimQuestion);
    expect(app.texts()).toContain("First line\n  Indented line");
    expect(app.count("id:form-markdown-pending-verbatim >> role:link")).toBe(0);
  });

  test("keeps single tildes literal and renders paired tildes as strikethrough", async () => {
    const app = await openUnit("form-markdown");
    expect(app.spanStyle("id:form-markdown-meta >> text:/~this~/").lineThrough).toBe(false);
    expect(app.spanStyle("id:form-markdown-meta >> text:/strike that/").lineThrough).toBe(true);
  });
});

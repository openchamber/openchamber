import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { markdownBlockquoteStates } from "../../src/ui/markdown-blockquote.states";
import reactDark from "../../units/markdown-blockquote/react.dark.layout.json";
import reactLight from "../../units/markdown-blockquote/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit } from "../helpers/open-unit";

describe("MarkdownBlockquote", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-blockquote", { colorScheme: scheme });
      for (const { id, paragraphs } of markdownBlockquoteStates) {
        const ids = [id, ...paragraphs.map((_, index) => `${id}-p${index + 1}`)];
        for (const part of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`React layout is missing ${part}`);
          if (isEmptyInBoth(app, part, expected)) continue;
          const selector = `id:${part}`;
          const layout = app.layout(selector);
          if (!layout) throw new Error(`NSH layout is missing ${part}`);
          expectReactBox({ id: part, count: app.count(selector), fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: part, count: 1, fill: expected.background });
          expectReactBox({ id: expected?.testID, height: layout.height }, { id: expected?.testID, height: expected.bounds.height });
          if (expected.text) {
            expect(app.spanStyle(`${selector} >> text:${expected.text}`)).toMatchObject({
              color: expected.color, fontSize: expected.font.size, fontWeight: expected.font.weight,
              lineHeight: expected.font.lineHeight,
            });
          }
        }
      }
      expect(app.texts()).toEqual(react.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []));
    });
  }

  test("headings come from recognized node kinds and preserve the quoted content", async () => {
    const app = await openUnit("markdown-blockquote");
    const texts = app.texts();
    expect(texts).toEqual([
      "Plain quote", "[!NOTE] trailing text",
      "Remarque", "Read this first.", "Astuce", "Second", "Important",
      "Avertissement", "Careful now", "Check the connection.", "Attention", "Keep a backup.",
      "Documentation configuration requirements",
      "Remarque", "שלום", "ציטוט קצר", "Quote with an accent",
      "Astuce", "Quote without an accent.",
    ]);
    expect(app.spanStyle("id:markdown-blockquote-warning-p1 >> text:now").fontWeight).toBe(700);
    expect(app.count("role:button")).toBe(0);
    expect(app.count("role:alert")).toBe(0);
  });

  test("explicit and automatically resolved RTL quotes put their gutter on the right", async () => {
    const app = await openUnit("markdown-blockquote");
    for (const name of ["rtl", "auto-rtl"]) {
      const id = `id:markdown-blockquote-${name}`;
      const quote = app.layout(id);
      const paragraph = app.layout(`${id}-p1`);
      expect(paragraph?.x).toBe(quote?.x);
      expect(Math.round((quote?.width ?? 0) - (paragraph?.width ?? 0))).toBe(15);
    }
  });
});

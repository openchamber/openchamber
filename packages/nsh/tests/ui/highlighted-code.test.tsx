import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { highlightedCodeStates } from "../../src/ui/highlighted-code.states";
import reactDark from "../../units/highlighted-code/react.dark.layout.json";
import reactLight from "../../units/highlighted-code/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "highlighted-code";

describe("HighlightedCode", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of highlightedCodeStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, tagged: expected !== undefined }).toEqual({ id, tagged: true });
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id,
          height: expected!.bounds.height,
          fill: expected!.background,
        });
      }
    });
  }

  test("shows every line of the code, in any language, known or not", async () => {
    const app = await openUnit(unit);
    const texts = app.texts().join("\n");
    for (const fragment of ["export const greet", "Hello, ${name}!", "plain <text> & \"quotes\"", "second line", "no language given", "\"count\": 3", "echo done"]) {
      expect(texts).toContain(fragment);
    }
  });

  test("wrapping keeps a long line inside the frame; without it the line scrolls in one row", async () => {
    const app = await openUnit(unit);
    const wrapped = app.layout("id:highlighted-code-bash-wrap")!;
    const scrolled = app.layout("id:highlighted-code-bash-scroll")!;
    expect(wrapped.width).toBe(280);
    expect(wrapped.height).toBeGreaterThan(scrolled.height);
    expect(scrolled.height).toBe(18);
  });

  test("a multi-line block is one line per line of code, without the final line break", async () => {
    const app = await openUnit(unit);
    expect(app.layout("id:highlighted-code-ts")!.height).toBe(3 * 18);
    expect(app.layout("id:highlighted-code-crlf")!.height).toBe(3 * 18);
  });

  test("a transparent style drops the code background", async () => {
    const app = await openUnit(unit);
    expect(app.viewStyle("id:highlighted-code-transparent")?.backgroundColor ?? null).toBeNull();
    expect(app.viewStyle("id:highlighted-code-ts")?.backgroundColor ?? null).not.toBeNull();
  });
});

import { expectReactBox } from "../helpers/react-box";
import { expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { LineDirectionMark, markPlainTextLineDirections, splitMarkedPlainTextLines, withLineDirectionMarks } from "../../src/ui/plain-text-line-direction";
import { plainTextLineDirectionStates } from "../../src/ui/plain-text-line-direction.states";
import reactDark from "../../units/plain-text-line-direction/react.dark.layout.json";
import reactLight from "../../units/plain-text-line-direction/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("plain text line direction", () => {
  test("marks English, Latin-first Arabic and Hebrew independently without changing the text", () => {
    const text = "Fix the login screen\nReact هي مكتبة لبناء واجهات المستخدم\n\nשלום";
    const marked = withLineDirectionMarks([text], "line");
    expect(marked.filter((node) => node instanceof LineDirectionMark)).toEqual([
      new LineDirectionMark("line-0", "ltr"),
      new LineDirectionMark("line-1", "rtl"),
      new LineDirectionMark("line-3", "rtl"),
    ]);
    expect(marked.filter((node) => !(node instanceof LineDirectionMark)).join("")).toBe(text);
  });

  test("ignores inline chips when choosing direction and leaves a numeric line unmarked", () => {
    type Inline = { label: string } | { direction: "ltr" | "rtl"; line: number };
    const chip = { label: "review-skill-name" };
    const marked = markPlainTextLineDirections<Inline>(
      ["React ", chip, " راجع هذا\n42\nok"],
      (node): node is Inline => node instanceof Object,
      (direction, line) => ({ direction, line }),
    );
    expect(marked).toEqual([
      { direction: "rtl", line: 0 },
      "React ",
      chip,
      " راجع هذا",
      "\n",
      "42",
      "\n",
      { direction: "ltr", line: 2 },
      "ok",
    ]);
    expect(marked[2]).toBe(chip);
    const text = marked.map((node) => node instanceof Object ? ("label" in node ? node.label : "") : node).join("");
    expect(text).toBe("React review-skill-name راجع هذا\n42\nok");
  });

  test("keeps fragment order and separator positions when a word or a line spans nodes", () => {
    const marked = withLineDirectionMarks(["", "\nRe", "act שלום", "\n", "\n"], "fragment");
    const direction = new LineDirectionMark("fragment-1", "rtl");
    expect(marked).toEqual([
      "\n",
      direction,
      "Re",
      "act שלום",
      "\n",
      "\n",
    ]);
    expect(splitMarkedPlainTextLines(marked)).toEqual([[], [direction, "Re", "act שלום"], []]);
    expect(withLineDirectionMarks([], "empty")).toEqual([]);
  });

  test("neutral text between two chips gets no override; the following Arabic paragraph does", () => {
    const first = { chip: "first-ref" };
    const second = { chip: "second-ref" };
    const arabic = "يرجى إعادة المحاولة.";
    const marked = withLineDirectionMarks([first, " — 42 ", second, `\n${arabic}`], "rtl");
    expect(marked).toEqual([first, " — 42 ", second, "\n", new LineDirectionMark("rtl-1", "rtl"), arabic]);
    expect(marked[0]).toBe(first);
    expect(marked[2]).toBe(second);
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's frame and line heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit("plain-text-line-direction", { colorScheme: scheme });
      const texts = app.texts();
      for (const { id, width, lineCount, chipIDs } of plainTextLineDirectionStates) {
        if (lineCount > 0) expect(app.layout(`id:${id}`)?.width).toBe(width);
        const lineIDs = Array.from({ length: lineCount }, (_, index) => `${id}-line-${index}`);
        const ids = [id, ...lineIDs, ...(chipIDs ?? []).map((part) => `${id}-${part}`)];
        for (const testID of ids) {
          const expected = react.nodes.find((node: { testID: string }) => node.testID === testID);
          expect(expected).toBeDefined();
          expect(app.count(`id:${testID}`)).toBe(expected?.bounds.height === 0 ? 0 : 1);
          expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: expected?.bounds.height });
          expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, fill: expected?.background,
          });
        }
      }
      expectReactTexts(app, react.nodes);
      expect(texts.some((text) => text.includes("راجع هذا"))).toBe(true);
      const first = "plain-text-line-direction-neutral-rtl-line-0-chip-0";
      const second = "plain-text-line-direction-neutral-rtl-line-0-chip-2";
      const reactFirst = react.nodes.find((node: { testID: string }) => node.testID === first);
      const reactSecond = react.nodes.find((node: { testID: string }) => node.testID === second);
      const nativeFirst = app.layout(`id:${first}`);
      const nativeSecond = app.layout(`id:${second}`);
      if (!reactFirst || !reactSecond || !nativeFirst || !nativeSecond) throw new Error("Expected both inline chip bounds");
      expect(Math.sign(nativeFirst.x - nativeSecond.x)).toBe(Math.sign(reactFirst.bounds.x - reactSecond.bounds.x));
    });
  }
});

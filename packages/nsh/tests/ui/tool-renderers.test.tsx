import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import type { JsonValue } from "@/lib/opencode/model";
import {
  capToolOutputText,
  coerceToText,
  formatEditOutput,
  parseDiffToUnified,
  parseReadToolOutput,
  TOOL_OUTPUT_MAX_CHARS,
  tryParseJsonOutput,
  unwrapTextBlocks,
} from "../../src/ui/tool-renderers";
import { toolRenderersStates } from "../../src/ui/tool-renderers.states";
import reactDark from "../../units/tool-renderers/react.dark.layout.json";
import reactLight from "../../units/tool-renderers/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...toolRenderersStates];

describe("ToolRenderers views", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("tool-renderers", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length - 2);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("tool-renderers");
    const texts = app.texts();
    // textContent keeps a line's indent, which neither the browser nor NSH draws.
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text.replace(/(Line \d+:)\s+/g, "$1"));
  });

  test("grep groups matches by file and counts them, singular for one", async () => {
    const app = await openUnit("tool-renderers");
    expect(app.texts()).toContain("Found 3 matches");
    expect(app.texts()).toContain("Found 1 match");
    expect(app.count("id:tool-renderers-grep-file-0-match-1")).toBe(1);
    expect(app.count("id:tool-renderers-grep-file-1-match-0")).toBe(1);
    expect(app.texts()).toContain("Line 12:");
  });

  test("a grep line without a number shows its text only, and an empty match is left out", async () => {
    const app = await openUnit("tool-renderers");
    expect(app.count("id:tool-renderers-grep-no-lines-file-0-match-0")).toBe(1);
    expect(app.count("id:tool-renderers-grep-no-lines-file-0-match-1")).toBe(0);
  });

  test("empty output draws nothing", async () => {
    const app = await openUnit("tool-renderers");
    expect(app.count("id:tool-renderers-grep-empty")).toBe(0);
    expect(app.count("id:tool-renderers-glob-empty")).toBe(0);
  });

  test("glob groups files by sorted folder in two columns, one on a phone", async () => {
    const app = await openUnit("tool-renderers");
    expect(app.texts()).toContain("Found 5 files");
    expect(app.texts()).toContain("src/lib/");
    const first = app.layout("id:tool-renderers-glob-dir-2-file-0");
    const second = app.layout("id:tool-renderers-glob-dir-2-file-1");
    expect(second?.y).toBe(first?.y);
    const mobileFirst = app.layout("id:tool-renderers-glob-mobile-dir-2-file-0");
    const mobileSecond = app.layout("id:tool-renderers-glob-mobile-dir-2-file-1");
    expect((mobileSecond?.y ?? 0) > (mobileFirst?.y ?? 0)).toBe(true);
    expect(app.texts()).toContain("//");
  });

  test("unstyled output has no tile fill", async () => {
    const app = await openUnit("tool-renderers");
    expect(app.viewStyle("id:tool-renderers-grep-unstyled")?.backgroundColor ?? null).toBe(null);
    expect(app.viewStyle("id:tool-renderers-grep")?.backgroundColor ?? null).not.toBe(null);
  });

  test("web search output a parser read draws as results, the rest as markdown", async () => {
    const app = await openUnit("tool-renderers");
    expect(app.shows("id:tool-renderers-websearch")).toBe(true);
    expect(app.shows("id:tool-renderers-websearch-markdown")).toBe(true);
  });
});

describe("capToolOutputText (issue #2265 renderer OOM guard)", () => {
  test("exposes a sane positive default cap", () => {
    expect(TOOL_OUTPUT_MAX_CHARS > 0).toBe(true);
  });

  test("returns short output and output at exactly the cap unchanged", () => {
    expect(capToolOutputText("hello world")).toBe("hello world");
    const atCap = "a".repeat(TOOL_OUTPUT_MAX_CHARS);
    expect(capToolOutputText(atCap)).toBe(atCap);
  });

  test("caps oversized output and never emits the full string", () => {
    const oversized = "x".repeat(TOOL_OUTPUT_MAX_CHARS + 10_000);
    const capped = capToolOutputText(oversized);
    expect(capped.length < oversized.length).toBe(true);
    expect(capped.startsWith("x".repeat(1000))).toBe(true);
    expect(capped).toContain("output truncated");
    expect(capped).toContain("10000 more characters");
  });

  test("honors a custom cap", () => {
    const capped = capToolOutputText("abcdefghij", 4);
    expect(capped.startsWith("abcd")).toBe(true);
    expect(capped).toContain("output truncated");
    expect(capped.includes("efghij")).toBe(false);
  });

  test("a simulated large webfetch payload is bounded well below its size", () => {
    const blob = "QUJD".repeat(1_500_000);
    const capped = capToolOutputText(blob);
    expect(capped.length < TOOL_OUTPUT_MAX_CHARS + 256).toBe(true);
    expect(capped).toContain("renderer from running out of memory");
  });
});

describe("unwrapTextBlocks (issue #5067 text-block tool results)", () => {
  const block = (text: string): JsonValue => ({ type: "text", text });
  const TEXT = "skills-root /c/a\nskills-root /c/b";
  const wrap = (value: JsonValue): JsonValue => [block(JSON.stringify(value))];

  test("joins text blocks on a newline, keeping inner newlines and padding", () => {
    expect(unwrapTextBlocks([block(TEXT)])).toBe(TEXT);
    expect(unwrapTextBlocks([block("a"), block("b")])).toBe("a\nb");
    expect(unwrapTextBlocks([block("  padded \n")])).toBe("  padded \n");
    expect(unwrapTextBlocks(block("alone"))).toBe("alone");
  });

  test("a leading empty block adds no separator, a trailing one does", () => {
    expect(unwrapTextBlocks([block(""), block("a")])).toBe("a");
    expect(unwrapTextBlocks([block(""), block(""), block("a")])).toBe("a");
    expect(unwrapTextBlocks([block("a"), block("")])).toBe("a\n");
    expect(unwrapTextBlocks([block("")])).toBe("");
    expect(unwrapTextBlocks([block(""), block(""), block("")])).toBe("");
  });

  test("unwraps serialized text-block lists, four passes at most", () => {
    const once: JsonValue = [block(TEXT)];
    const twice = wrap(once);
    const thrice = wrap(twice);
    const four = wrap(thrice);
    expect(unwrapTextBlocks(twice)).toBe(TEXT);
    expect(unwrapTextBlocks(thrice)).toBe(TEXT);
    expect(unwrapTextBlocks(four)).toBe(TEXT);
    expect(unwrapTextBlocks(wrap(four))).toBe(JSON.stringify(once));
    expect(unwrapTextBlocks([block(JSON.stringify(block("inner")))])).toBe("inner");
  });

  test("accepts extra fields and keeps text that merely looks like JSON", () => {
    const inner = { type: "text", text: "inner", annotations: { priority: 1 } };
    expect(unwrapTextBlocks(inner)).toBe("inner");
    expect(unwrapTextBlocks([{ ...inner, text: JSON.stringify(inner) }])).toBe("inner");
    for (const text of ['{"k":1}', "[1,2]", "[]", "[not json]", '[{"type":"image","data":"x"}]']) {
      expect(unwrapTextBlocks([block(text)])).toBe(text);
    }
    const mixed = JSON.stringify([block("text"), { type: "image", data: "x" }]);
    expect(unwrapTextBlocks([block(mixed)])).toBe(mixed);
    const big = JSON.stringify(Array(250_000).fill(0));
    expect(unwrapTextBlocks([block(big)])).toBe(big);
  });

  test("does not truncate the text it unwraps", () => {
    const text = "  first\n" + "content\n".repeat(100_000) + "last  ";
    expect(unwrapTextBlocks([block(text)])).toBe(text);
  });

  test("returns null for anything that is not a non-empty list of text blocks", () => {
    const values: JsonValue[] = [{ command: "ls", exit: 0 }, [block("a"), { type: "image", data: "x" }], [{ type: "text" }], [{ type: "text", text: 1 }], [], {}, null, "text", [null]];
    for (const value of values) {
      expect(unwrapTextBlocks(value)).toBe(null);
    }
  });
});

describe("tool output helpers", () => {
  test("coerceToText passes strings, stringifies scalars and JSON, and falls back for nothing", () => {
    expect(coerceToText("a")).toBe("a");
    expect(coerceToText(3)).toBe("3");
    expect(coerceToText(true)).toBe("true");
    expect(coerceToText(null, "none")).toBe("none");
    expect(coerceToText(undefined)).toBe("");
    expect(coerceToText({ a: 1 })).toBe('{"a":1}');
  });

  test("tryParseJsonOutput reads only objects and arrays", () => {
    expect(tryParseJsonOutput('{"a":1}')).toEqual({ data: { a: 1 }, isJson: true });
    expect(tryParseJsonOutput("[1]")).toEqual({ data: [1], isJson: true });
    expect(tryParseJsonOutput("42")).toEqual({ data: null, isJson: false });
    expect(tryParseJsonOutput("{broken")).toEqual({ data: null, isJson: false });
    expect(tryParseJsonOutput("")).toEqual({ data: null, isJson: false });
  });

  test("formatEditOutput strips the file wrapper and diagnostics, and falls back to the metadata diff", () => {
    expect(formatEditOutput("<file>\n00001| a\n</file>", "read")).toBe("a");
    expect(formatEditOutput("Edited.\n\nLSP errors detected\n<diagnostics file=\"a\">x</diagnostics>", "edit")).toBe("Edited.");
    expect(formatEditOutput("", "edit", { diff: " --- a\n+++ b " })).toBe("--- a\n+++ b");
    expect(formatEditOutput("", "edit", { files: [{ patch: "@@ -1 +1 @@" }] })).toBe("@@ -1 +1 @@");
  });

  test("parseReadToolOutput numbers file lines and marks the truncation note", () => {
    const parsed = parseReadToolOutput("<type>file</type><content>1: one\n2: two\n(File has more lines. Use offset 3)</content>");
    expect(parsed.type).toBe("file");
    expect(parsed.lines.map((line) => line.lineNumber)).toEqual([1, 2, null]);
    expect(parsed.lines[2]?.isInfo).toBe(true);
    expect(parseReadToolOutput("<type>directory</type><content>1: a</content>").lines[0]?.lineNumber).toBe(null);
    expect(parseReadToolOutput("plain").type).toBe("unknown");
  });

  test("parseDiffToUnified numbers added, removed and context lines per hunk", () => {
    const hunks = parseDiffToUnified("Index: src/a.ts\n===\n--- a\n+++ b\n@@ -1,2 +1,2 @@\n same\n-old\n+new");
    expect(hunks).toEqual([{
      file: "a.ts",
      oldStart: 1,
      newStart: 1,
      lines: [
        { type: "context", lineNumber: 1, content: "same" },
        { type: "removed", lineNumber: 2, content: "old" },
        { type: "added", lineNumber: 2, content: "new" },
      ],
    }]);
  });
});

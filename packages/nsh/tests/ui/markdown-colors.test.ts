import { describe, expect, test } from "bun:test";
import type { EditorDecoration } from "nsh/base";

import { createMarkdownColors } from "../../src/ui/code-mirror-editor/markdown-colors";
import type { MarkdownLook } from "../../src/ui/code-mirror-editor/markdown-colors";

const NAMES = new Map([
  ["text-syntax-variable", "url"], ["text-syntax-string", "string"], ["text-syntax-keyword", "keyword"], ["text-syntax-comment", "mark"],
  ["text-[color:color-mix(in_srgb,var(--muted-foreground)_40%,var(--foreground)_60%)]", "list"], ["text-markdown-blockquote", "quote"],
]);

function colored(value: string, decorations: readonly EditorDecoration[] | undefined) {
  const lines = value.split("\n");
  const offset = ({ line, column }: { line: number; column: number }) => lines.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0) + column;
  return decorations?.map(({ range, class: classes }) => {
    const [color, ...rest] = classes?.split(" ") ?? [];
    return `${[NAMES.get(color), ...rest].join(" ")}: ${value.slice(offset(range.start), offset(range.end))}`;
  });
}
const colors = (value: string, look: MarkdownLook) => colored(value, createMarkdownColors()(value, look));

describe("Markdown colors of the editors", () => {
  test("a plan or a skill greys the marks and tints the list's text", () => {
    expect(colors("Text **bold** and `code`\n\n- one **two**\n", "source")).toEqual([
      "mark: **", "mark: **", "mark: `", "string: code", "mark: `", "mark: -", "list:  one ", "mark: **", "list: two", "mark: **",
    ]);
    expect(colors("1. first\n\n> quoted\n", "source")).toEqual(["mark: 1.", "list:  first", "mark italic: >", "quote italic:  quoted"]);
    expect(colors("[site](https://a.b)", "source")).toEqual(["string: [site](", "url: https://a.b", "string: )"]);
  });

  test("the file editor tints a list with its marker and leaves marks in text to the highlighter", () => {
    expect(colors("Text **bold** and [site](https://a.b)\n\n- one **two** `x`\n\n> quoted\n", "file")).toEqual(["list: - one **two** `x`", "quote italic: > quoted"]);
  });

  test("code of a named language keeps its own colors", () => {
    expect(colors("```js\nconst a = 1\n```\n", "source")).toEqual(["mark: ```", "keyword: js", "mark: ```"]);
    expect(colors("```\nplain\n```\n", "source")).toEqual(["mark: ```", "string: plain", "mark: ```"]);
  });

  test("code of a named language keeps its own colors inside a list or a quote of a file", () => {
    for (const value of ["1. Install\n\n   ```bash\n   npm install\n   ```\n", "> ```js\n> const a = 1\n> ```\n"]) {
      const drawn = colors(value, "file")?.join("\n");
      expect(drawn).toContain("```");
      expect(drawn).not.toMatch(/npm install|const a/);
    }
    expect(colors("- a\n\n  ```\n  plain\n  ```\n", "file")?.join("\n")).toContain("plain");
  });

  test("the properties at the top of a skill stay as they are", () => {
    expect(colors("---\nname: x\ntags:\n  - a\n---\n\n- one\n", "source")).toEqual(["mark: -", "list:  one"]);
  });

  test("typing gives the same colors as opening the text anew", () => {
    const parse = createMarkdownColors();
    for (const value of ["", "- a", "- a **b", "- a **b**", "- a **b**\n\n> c", "x- a **b**\n\n> c", "> c"]) {
      expect(parse(value, "source")).toEqual(createMarkdownColors()(value, "source"));
    }
  });

  test("a very long file is left to the highlighter", () => {
    expect(createMarkdownColors()("- a\n".repeat(26_000), "file")).toBeUndefined();
  });
});

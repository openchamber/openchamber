import { describe, expect, test } from "nsh/test";

import { readFileSymbols } from "../../src/ui/code-mirror-editor/file-symbols";
import { documentSymbolsPanelDocuments } from "../../src/ui/document-symbols-panel.states";

const outline = async (path: string, lines: string[]) =>
  (await readFileSymbols(lines.join("\n"), path)).map(({ name, kind, line, depth }) => [name, kind, line, depth]);

describe("the symbols of a file", () => {
  for (const [document, path] of [
    ["markdown", "/repo/README.md"], ["typescript", "/repo/main.ts"], ["python", "/repo/main.py"],
    ["go", "/repo/main.go"], ["rust", "/repo/main.rs"], ["plain", "/repo/notes.txt"],
  ] as const) {
    test(`${document} gives the symbols React lists, with their places`, async () => {
      const { text, symbols } = documentSymbolsPanelDocuments[document];
      expect(await readFileSymbols(text, path)).toEqual(symbols);
    });
  }

  test("code in comments, strings and JSX text is not listed", async () => {
    expect(await outline("/repo/view.tsx", [
      "// function a() {}",
      "const s = 'function b() {}';",
      "function One() {",
      "  return <p>don't {name && <b>they won't</b>}</p>;",
      "}",
      "function Two() {}",
    ])).toEqual([["One", "function", 3, 0], ["Two", "function", 6, 0]]);
  });

  test("a Markdown file lists its headings, not the functions or # lines of its code blocks", async () => {
    expect(await outline("/repo/guide.md", ["# Guide", "```ts", "function a() {}", "```", "```sh", "# comment", "```", "## End"]))
      .toEqual([["Guide", "heading", 1, 0], ["End", "heading", 8, 1]]);
  });

  test("places count a Windows line break as one character, as the editor does", async () => {
    expect((await readFileSymbols("const a = 1;\r\nfunction b() {}\r\n", "/repo/a.js")).map(({ from, line }) => [from, line]))
      .toEqual([[22, 2]]);
  });
});

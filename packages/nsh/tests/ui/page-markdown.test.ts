import { expect, test } from "bun:test";

import { fillColumns, fitColumns, headingWidth } from "../../src/web/page/markdown/columns";
import { blocksText, eachCode, type Block } from "../../src/web/page/markdown/document";
import { findTerms } from "../../src/web/page/markdown/search";
import { colorOf } from "../../src/web/page/markdown/view";

test("columns that fit keep their own width and the others share what is left", () => {
  expect(fitColumns([100, 900, 900], 700, true)).toEqual([100, 300, 300]);
  expect(fitColumns([100, 200], 700, true)).toEqual([100, 200]);
});

test("a column whose share is too narrow to read gets a readable width, and the table scrolls", () => {
  expect(fitColumns([400, 400, 400, 400], 400, true)).toEqual([280, 280, 280, 280]);
  expect(fitColumns([400, 60], 100, true)).toEqual([280, 60]);
});

test("without wrapping no column is wider than the table's room", () => {
  expect(fitColumns([900, 50], 500, false)).toEqual([500, 50]);
  expect(fitColumns([900], 0, true)).toEqual([320]);
});

test("a table that fills its room grows each column in proportion", () => {
  expect(fillColumns([100, 300], 800)).toEqual([200, 600]);
  expect(fillColumns([500, 500], 800)).toEqual([500, 500]);
});

test("a heading widens its column only up to a limit, or to its longest word", () => {
  expect(headingWidth(60, 40)).toBe(61);
  expect(headingWidth(400, 40)).toBe(121);
  expect(headingWidth(400, 180.2)).toBe(182);
});

test("a find counts matches in reading order and leaves out a text whose lowercase has another length", () => {
  expect(findTerms("Alpha beta ALPHA", ["beta", "alpha"])).toEqual([{ start: 0, end: 5 }, { start: 6, end: 10 }, { start: 11, end: 16 }]);
  expect(findTerms("aaa", ["aa"])).toEqual([{ start: 0, end: 2 }]);
  expect(findTerms("İstanbul", ["stan"])).toEqual([]);
  expect(findTerms("Київ", ["київ"])).toEqual([{ start: 0, end: 4 }]);
});

test("the text for the reading direction leaves out code", () => {
  const blocks: Block[] = [{ type: "paragraph", content: [{ type: "text", text: "one " }, { type: "code", code: "two" }, { type: "strong", content: [{ type: "text", text: "three" }] }] }];
  expect(blocksText(blocks)).toBe(" one  three");
});

test("codes that can be pressed are found in every block, but not inside a link", () => {
  const code = (text: string) => ({ type: "code", code: text }) as const;
  const inline: string[] = [];
  const block: string[] = [];
  eachCode([
    { type: "blockquote", children: [{ type: "paragraph", content: [code("a"), { type: "link", url: "#", content: [code("no")] }] }] },
    { type: "list", items: [{ children: [{ type: "codeBlock", code: "b" }] }] },
    { type: "table", head: [{ content: [code("c")] }], rows: [[{ content: [{ type: "emphasis", content: [code("d")] }] }], [{ content: [], children: [{ type: "details", summary: [code("e")], children: [{ type: "paragraph", content: [code("f")] }] }] }]] },
  ], (text) => { inline.push(text); }, (text) => { block.push(text); });
  expect(inline).toEqual(["a", "c", "d", "e", "f"]);
  expect(block).toEqual(["b"]);
});

test("a marker takes the last text color of its classes", () => {
  expect(colorOf("text-primary text-muted-foreground")).toBe("var(--p-muted-foreground)");
  expect(colorOf("text-current")).toBe("currentColor");
  expect(colorOf("mt-1")).toBe("");
});

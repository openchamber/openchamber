import { describe, expect, test } from "bun:test";
import { rehypeTextDirection } from "@/components/chat/markdown/rehypeTextDirection";
const text = (value) => ({ type: "text", value });
const el = (tagName, children = [], properties = {}) => ({ type: "element", tagName, properties, children });
const run = (children) => {
  const tree = { type: "root", children };
  rehypeTextDirection()(tree);
  return tree;
};
const hebrew = "שלום עולם זה טקסט";
const arabic = "مرحبا بالعالم";

describe("rehypeTextDirection", () => {
  test("empty tree", () => {
    expect(run([]));
  });
  test("ltr paragraph", () => {
    expect(run([el("p", [text("Hello world")])]));
  });
  test("rtl paragraph", () => {
    expect(run([el("p", [text(hebrew)])]));
  });
  test("arabic heading keeps properties", () => {
    expect(run([el("h2", [text(arabic)], { id: "x" })]));
  });
  test("no letters", () => {
    expect(run([el("p", [text("123 — 456 !!")])]));
  });
  test("mixed majority ltr", () => {
    expect(run([el("p", [text(`one two three ${arabic}`)])]));
  });
  test("mixed tie is rtl", () => {
    expect(run([el("p", [text("one two שלום עולם")])]));
  });
  test("inline code and urls ignored for rtl count", () => {
    expect(run([el("p", [text(`${hebrew} \`some code here\` https://example.com/a/b/c`)])]));
  });
  test("code children are skipped", () => {
    expect(run([el("p", [text("שלום"), el("code", [text("lots of english words in code")])])]));
  });
  test("word breaks between nested blocks", () => {
    expect(run([el("li", [el("p", [text("שלום")]), el("p", [text("עולם")])])]));
  });
  test("list with uniform items", () => {
    expect(run([el("ul", [el("li", [text(hebrew)]), text(`
`), el("li", [text(arabic)])])]));
  });
  test("list with mixed items", () => {
    expect(run([el("ol", [el("li", [text(hebrew)]), el("li", [text("English item")])])]));
  });
  test("list with items without letters", () => {
    expect(run([el("ul", [el("li", [text("1.")]), el("li", [text("—")])])]));
  });
  test("blockquote contains paragraphs", () => {
    expect(run([el("blockquote", [el("p", [text(hebrew)]), el("p", [text("ok")])])]));
  });
  test("table", () => {
    expect(run([el("table", [el("tr", [el("td", [text("שלום")]), el("td", [text("עולם")])])])]));
  });
  test("div wraps paragraph", () => {
    expect(run([el("div", [el("p", [text(arabic)])]), text("top-level text")]));
  });
  test("details is skipped as text but children annotated", () => {
    expect(run([el("p", [text("hello"), el("details", [el("p", [text(hebrew)])])])]));
  });
  test("comment-like node", () => {
    expect(run([el("p", [{ type: "comment", value: "x" }, text("abc")])]));
  });
});

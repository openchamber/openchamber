import { describe, expect, test } from "bun:test";
import { remarkMathCompatibility } from "@/components/chat/markdown/remarkMathCompatibility";
const pos = (start, end) => ({ start: { line: 1, column: start + 1, offset: start }, end: { line: 1, column: end + 1, offset: end } });
const text = (value, start) => ({ type: "text", value, position: pos(start, start + value.length) });
const math = (source, start, end, type = "inlineMath") => {
  const raw = source.slice(start, end);
  const width = raw.startsWith("$$") ? 2 : raw.startsWith("$") || raw.startsWith("\\") ? raw.startsWith("$") ? 1 : 2 : 0;
  return { type, value: raw.slice(width, raw.length - width), position: pos(start, end) };
};
const setup = () => {
  const store = {};
  const processor = { data: () => store };
  const transformer = remarkMathCompatibility.call(processor);
  return { store, transformer };
};
const run = (source, children) => {
  const { transformer } = setup();
  const tree = { type: "root", children: [{ type: "paragraph", children }] };
  transformer(tree, { toString: () => source });
  return tree;
};
const one = (source, start, end) => run(source, [math(source, start, end)]);

describe("remarkMathCompatibility setup", () => {
  test("registers extensions", () => {
    const { store } = setup();
    expect(Object.keys(store));
    expect(store.micromarkExtensions?.length);
    expect(store.fromMarkdownExtensions?.length);
  });
  test("appends to existing lists", () => {
    const store = { micromarkExtensions: ["x"], fromMarkdownExtensions: ["y"] };
    remarkMathCompatibility.call({ data: () => store });
    expect(store.micromarkExtensions.length);
    expect(store.fromMarkdownExtensions.length);
  });
});

describe("remarkMathCompatibility transform", () => {
  test("formula stays", () => {
    expect(one("see $x^2$ here", 4, 9));
  });
  test("display dollars become math-display", () => {
    expect(one("$$a+b$$", 0, 7));
  });
  test("backslash paren stays", () => {
    expect(one("\\(x\\)", 0, 5));
  });
  test("display math node untouched", () => {
    expect(run(`$$
x
$$`, [math(`$$
x
$$`, 0, 7, "math")]));
  });
  test("amount only is text", () => {
    expect(one("costs $5.00$ now", 6, 12));
  });
  test("letter before dollar is text", () => {
    expect(one("a$x$", 1, 4));
  });
  test("value with leading space is text", () => {
    expect(one("$ x$", 0, 4));
  });
  test("value with trailing space is text", () => {
    expect(one("$x $", 0, 4));
  });
  test("currency code suffix is text", () => {
    expect(one("$5 USD$", 0, 7));
  });
  test("spaced currency then digit is text", () => {
    expect(one("$x US$ 20", 0, 6));
  });
  test("spaced currency then word stays", () => {
    expect(one("$x US$ total", 0, 6));
  });
  test("digit right after is text", () => {
    expect(one("$x$5", 0, 3));
  });
  test("missing position stays", () => {
    expect(run("$x$", [{ type: "inlineMath", value: "x" }]));
  });
  test("link whose label equals url", () => {
    const source = "https://e.com/$a$";
    expect(run(source, [{ type: "link", url: source, children: [text("https://e.com/", 0), math(source, 14, 17)] }]));
  });
  test("link with a different label", () => {
    const source = "[$a$](https://e.com)";
    expect(run(source, [{ type: "link", url: "https://e.com", children: [math(source, 1, 4)] }]));
  });
  test("nested nodes are walked", () => {
    const source = "**$5$**";
    expect(run(source, [{ type: "strong", children: [math(source, 2, 5)] }]));
  });
  test("several siblings", () => {
    const source = "$a$ and $1,000$ and $$b$$";
    expect(run(source, [math(source, 0, 3), text(" and ", 3), math(source, 8, 15), text(" and ", 15), math(source, 20, 25)]));
  });
  test("leaf without children", () => {
    const { transformer } = setup();
    const tree = { type: "text", value: "x" };
    transformer(tree, { toString: () => "x" });
    expect(tree);
  });
});

import { describe, expect, test } from "bun:test";
import { CODE_LINE_CLASS, codeBlockHtml, codeLineHtml, codeLineInnerHtml } from "@/components/chat/markdown/codeBlockHtml";
const tok = (value) => value;

describe("CODE_LINE_CLASS", () => {
  test("value", () => {
    expect(CODE_LINE_CLASS);
  });
});

describe("codeLineInnerHtml", () => {
  test("no tokens", () => {
    expect(codeLineInnerHtml([]));
  });
  test("one empty token", () => {
    expect(codeLineInnerHtml([tok({ content: "" })]));
  });
  test("two empty tokens", () => {
    expect(codeLineInnerHtml([tok({ content: "" }), tok({ content: "" })]));
  });
  test("plain token", () => {
    expect(codeLineInnerHtml([tok({ content: "const x = 1;" })]));
  });
  test("escaping", () => {
    expect(codeLineInnerHtml([tok({ content: `a < b && c > d\r"q"'s'` })]));
  });
  test("color and background", () => {
    expect(codeLineInnerHtml([tok({ content: "x", color: "#ff0000", bgColor: "#000" })]));
  });
  test("htmlStyle camel case and empty values", () => {
    expect(codeLineInnerHtml([tok({ content: "y", htmlStyle: { fontStyle: "italic", textDecorationLine: "underline", fontWeight: "", opacity: null, zIndex: 0 }, color: undefined })]));
  });
  test("style value with quote", () => {
    expect(codeLineInnerHtml([tok({ content: "z", htmlStyle: { fontFamily: '"Fira Code", <mono>' } })]));
  });
  test("attributes renamed and escaped", () => {
    expect(codeLineInnerHtml([tok({ content: "w", htmlAttrs: { className: "a b", tabIndex: 0, "data-x": 'q"<&>', title: null, hidden: undefined } })]));
  });
  test("several tokens with unicode", () => {
    expect(codeLineInnerHtml([tok({ content: "// привіт \uD83D\uDC4B", color: "#888" }), tok({ content: "\t" })]));
  });
});

describe("codeLineHtml", () => {
  test("empty line", () => {
    expect(codeLineHtml([]));
  });
  test("tokens", () => {
    expect(codeLineHtml([tok({ content: "a" }), tok({ content: "b", color: "red" })]));
  });
});

describe("codeBlockHtml", () => {
  test("empty block", () => {
    expect(codeBlockHtml([]));
  });
  test("lines", () => {
    expect(codeBlockHtml([[tok({ content: "line 1" })], [], [tok({ content: "<3" })]]));
  });
  test("cached per array identity", () => {
    const lines = [[tok({ content: "a" })]];
    const first = codeBlockHtml(lines);
    lines.push([tok({ content: "b" })]);
    const second = codeBlockHtml(lines);
    expect(first === second);
    expect(second);
    expect(codeBlockHtml([...lines]));
  });
});

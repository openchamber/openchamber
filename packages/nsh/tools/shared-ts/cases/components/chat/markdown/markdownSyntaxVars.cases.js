import { describe, expect, test } from "bun:test";
import { getMarkdownSyntaxVars } from "@/components/chat/markdown/markdownSyntaxVars";
const base = {
  background: "#111",
  foreground: "#eee",
  comment: "#777",
  keyword: "#c0f",
  string: "#0c0",
  number: "#fa0",
  function: "#09f",
  variable: "#ddd",
  type: "#0ff",
  operator: "#f55"
};
const theme = (syntax) => ({
  colors: { syntax: { base, ...syntax }, status: { success: "#0f0", error: "#f00" } }
});

describe("getMarkdownSyntaxVars", () => {
  test("base only", () => {
    expect(getMarkdownSyntaxVars(theme({})));
  });
  test("with tokens", () => {
    expect(getMarkdownSyntaxVars(theme({ tokens: { variableProperty: "#123", className: "#456", method: "#789", punctuation: "#aaa", tag: "#bbb", custom: "#ccc" } })));
  });
  test("class fallback token", () => {
    expect(getMarkdownSyntaxVars(theme({ tokens: { class: "#321" } })));
  });
  test("with diff highlights", () => {
    expect(getMarkdownSyntaxVars(theme({ highlights: { diffAdded: "#a0ffa0", diffRemoved: "#ffa0a0" } })));
  });
  test("highlights without diff colors", () => {
    expect(getMarkdownSyntaxVars(theme({ highlights: {} })));
  });
});

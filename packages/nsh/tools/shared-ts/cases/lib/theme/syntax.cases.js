import { describe, expect, test } from "bun:test";
import { resolveSyntaxTokens } from "@/lib/theme/syntax";
const base = {
  background: "#070b11",
  foreground: "#e6edf3",
  comment: "#8b949e",
  keyword: "#ff7b72",
  string: "#39c5cf",
  number: "#58a6ff",
  function: "#bc8cff",
  variable: "#d29922",
  type: "#f0883e",
  operator: "#79c0ff"
};

describe("resolveSyntaxTokens", () => {
  test("base only", () => {
    expect(resolveSyntaxTokens({ base }));
  });
  test("empty tokens", () => {
    expect(resolveSyntaxTokens({ base, tokens: {} }));
  });
  test("token overrides feed derived roles", () => {
    expect(resolveSyntaxTokens({
      base,
      tokens: {
        variableProperty: "#111111",
        class: "#222222",
        method: "#333333",
        interface: "#444444",
        punctuation: "#555555",
        tag: "#666666",
        stringEscape: "#777777"
      }
    }));
  });
  test("className wins over class", () => {
    expect(resolveSyntaxTokens({ base, tokens: { class: "#aaaaaa", className: "#bbbbbb" } }));
  });
  test("tokens are spread last", () => {
    expect(resolveSyntaxTokens({ base, tokens: { keywordControl: "#010101", parameter: "#020202", custom: "#030303" } }));
  });
});

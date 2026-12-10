import { describe, expect, test } from "bun:test";
import { readPreviewHeadings } from "@/components/views/markdownPreviewHeadings";
const heading = (tagName, textContent) => ({ tagName, textContent, id: `${tagName}-${textContent}` });
const container = (elements) => {
  const selectors = [];
  const element = {
    querySelectorAll: (selector) => {
      selectors.push(selector);
      return elements;
    }
  };
  return { element, selectors };
};

describe("readPreviewHeadings", () => {
  test("selector used", () => {
    const { element, selectors } = container([]);
    readPreviewHeadings(element);
    expect(selectors);
  });
  test("no headings", () => {
    expect(readPreviewHeadings(container([]).element));
  });
  test("levels and text", () => {
    expect(readPreviewHeadings(container([heading("H1", "Title"), heading("H2", "Section"), heading("H6", "Deep")]).element));
  });
  test("whitespace collapsed and trimmed", () => {
    expect(readPreviewHeadings(container([heading("H3", `  Multi 
	 line   heading `)]).element));
  });
  test("empty and null text skipped", () => {
    expect(readPreviewHeadings(container([heading("H1", ""), heading("H2", "   "), heading("H3", null), heading("H4", "kept")]).element));
  });
  test("Unicode text", () => {
    expect(readPreviewHeadings(container([heading("H2", "Розділ \uD83D\uDE80 ünï")]).element));
  });
});

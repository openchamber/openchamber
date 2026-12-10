import { describe, expect, test } from "bun:test";
import { findReplyProseElement } from "@/components/chat/message/replyProse";
const queries = [];
const root = (elements) => ({
  querySelectorAll: (selector) => {
    queries.push(selector);
    return elements.map((item) => ({
      name: item.name,
      closest: (sel) => {
        queries.push(sel);
        return item.inReasoning ? { reasoning: true } : null;
      }
    }));
  }
});

describe("findReplyProseElement", () => {
  test("no elements", () => {
    expect(findReplyProseElement(root([])));
  });
  test("first element is prose", () => {
    expect(findReplyProseElement(root([{ name: "a", inReasoning: false }, { name: "b", inReasoning: false }])));
  });
  test("skips reasoning", () => {
    expect(findReplyProseElement(root([{ name: "r1", inReasoning: true }, { name: "r2", inReasoning: true }, { name: "p", inReasoning: false }])));
  });
  test("all reasoning", () => {
    expect(findReplyProseElement(root([{ name: "r1", inReasoning: true }])));
  });
  test("selectors used", () => {
    expect(queries);
  });
});

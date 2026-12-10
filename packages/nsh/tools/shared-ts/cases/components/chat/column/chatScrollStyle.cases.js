import { describe, expect, test } from "bun:test";
import { CHAT_SCROLL_STYLE } from "@/components/chat/column/chatScrollStyle";

describe("CHAT_SCROLL_STYLE", () => {
  test("value", () => {
    expect(CHAT_SCROLL_STYLE);
  });
});

import { describe, expect, test } from "bun:test";
import { INLINE_TEXT_LINK_STYLE, USER_BUBBLE_TEXT_LINK_CLASS } from "@/components/chat/message/body/userBubbleLinkStyle";

describe("constants", () => {
  test("values", () => {
    expect(USER_BUBBLE_TEXT_LINK_CLASS);
    expect(INLINE_TEXT_LINK_STYLE);
  });
});

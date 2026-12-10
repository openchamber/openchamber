import { describe, expect, test } from "bun:test";
import { CONTAIN_LAYOUT_STYLE, INLINE_MESSAGE_ACTIONS_CLASS_NAME, MESSAGE_FOOTER_CONTAINER_STYLE } from "@/components/chat/message/body/messageBodyStyles";

describe("constants", () => {
  test("values", () => {
    expect(CONTAIN_LAYOUT_STYLE);
    expect(MESSAGE_FOOTER_CONTAINER_STYLE);
    expect(INLINE_MESSAGE_ACTIONS_CLASS_NAME);
  });
});

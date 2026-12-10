import { describe, expect, test } from "bun:test";
import { MESSAGE_JUMP_GAP_PX, REPLY_START_GAP_PX } from "@/components/chat/lib/scroll/scrollGaps";

describe("scroll gaps", () => {
  test("values", () => {
    expect(MESSAGE_JUMP_GAP_PX);
    expect(REPLY_START_GAP_PX);
  });
});

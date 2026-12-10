import { describe, expect, test } from "bun:test";
import { isMiniChatWindow, markMiniChatWindow } from "@/lib/miniChatWindow";

describe("mini chat window flag", () => {
  test("off, then on, and stays on", () => {
    expect(isMiniChatWindow());
    markMiniChatWindow();
    expect(isMiniChatWindow());
    markMiniChatWindow();
    expect(isMiniChatWindow());
  });
});

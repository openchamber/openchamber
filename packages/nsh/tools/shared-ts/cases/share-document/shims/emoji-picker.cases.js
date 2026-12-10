import { describe, expect, test } from "bun:test";
import { useEmojiPicker } from "@/share-document/shims/emoji-picker";

describe("useEmojiPicker", () => {
  test("default enabled", () => {
    expect(useEmojiPicker({ current: null }));
  });
  test("disabled", () => {
    expect(useEmojiPicker({ current: null }, false));
  });
});

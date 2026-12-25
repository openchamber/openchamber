import { describe, expect, test } from "nsh/test";

import { useUIStore } from "@/stores/useUIStore";

import { chatColumnWidth, columnMaxWidth, inputColumnWidth } from "../../src/ui/chat-column-width";

describe("the chat's columns follow the Chat width setting", () => {
  for (const [width, transcript, input] of [["default", 768, 768], ["wider", 1024, 1024], ["full", "100%", 1024]] as const) {
    test(width, () => {
      useUIStore.setState({ chatWidth: width });
      expect(columnMaxWidth(chatColumnWidth())).toBe(transcript);
      expect(inputColumnWidth()).toBe(input);
      useUIStore.setState({ chatWidth: "default" });
    });
  }
});

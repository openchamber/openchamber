import { describe, expect, test } from "bun:test";
import { EMPTY_ROW_MESSAGE_IDS, EMPTY_STATIC_ENTRY_MESSAGES, EMPTY_UNGROUPED_MESSAGE_IDS } from "@/components/chat/timeline/emptyCollections";

describe("empty collections", () => {
  test("values", () => {
    expect(EMPTY_STATIC_ENTRY_MESSAGES);
    expect(EMPTY_UNGROUPED_MESSAGE_IDS);
    expect(EMPTY_ROW_MESSAGE_IDS);
  });
});

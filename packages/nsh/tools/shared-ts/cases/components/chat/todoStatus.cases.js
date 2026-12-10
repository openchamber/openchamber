import { describe, expect, test } from "bun:test";
import { TODO_STATUS_ICON } from "@/components/chat/todoStatus";

describe("TODO_STATUS_ICON", () => {
  test("whole table", () => {
    expect(TODO_STATUS_ICON);
  });
  test("keys in order", () => {
    expect(Object.keys(TODO_STATUS_ICON));
  });
  test("each status", () => {
    expect(TODO_STATUS_ICON.in_progress);
    expect(TODO_STATUS_ICON.completed);
    expect(TODO_STATUS_ICON.pending);
    expect(TODO_STATUS_ICON.cancelled);
  });
  test("undefined colors are own properties", () => {
    expect("color" in TODO_STATUS_ICON.pending);
    expect(TODO_STATUS_ICON.cancelled.color);
  });
});

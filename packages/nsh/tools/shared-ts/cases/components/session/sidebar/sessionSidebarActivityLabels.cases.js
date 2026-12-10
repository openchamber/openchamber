import { describe, expect, test } from "bun:test";
import { ACTIVITY_TITLE_KEY, isBuiltinActivityKey } from "@/components/session/sidebar/sessionSidebarActivityLabels";
const key = (value) => value;

describe("ACTIVITY_TITLE_KEY", () => {
  test("value", () => {
    expect(ACTIVITY_TITLE_KEY);
  });
});

describe("isBuiltinActivityKey", () => {
  test("each builtin key", () => {
    expect(["pages", "pinned", "work", "chats", "timeline"].map((value) => isBuiltinActivityKey(key(value))));
  });
  test("an extension key", () => {
    expect(isBuiltinActivityKey(key("extension:foo")));
  });
  test("empty string", () => {
    expect(isBuiltinActivityKey(key("")));
  });
  test("inherited Object property names", () => {
    expect(["toString", "constructor", "hasOwnProperty", "__proto__"].map((value) => isBuiltinActivityKey(key(value))));
  });
  test("case differs", () => {
    expect(isBuiltinActivityKey(key("Pages")));
  });
});

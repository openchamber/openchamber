import { describe, expect, test } from "bun:test";
import { SESSION_EVENT_LABEL_KEYS } from "@/lib/guests/session-event-labels";

describe("SESSION_EVENT_LABEL_KEYS", () => {
  test("table", () => {
    expect(SESSION_EVENT_LABEL_KEYS);
  });
  test("keys in order", () => {
    expect(Object.keys(SESSION_EVENT_LABEL_KEYS));
  });
});

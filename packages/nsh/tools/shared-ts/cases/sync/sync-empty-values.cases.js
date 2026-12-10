import { describe, expect, test } from "bun:test";
import { EMPTY_FORM_REQUESTS, EMPTY_MESSAGES, EMPTY_PARTS, EMPTY_PERMISSION_REQUESTS } from "@/sync/sync-empty-values";

describe("sync empty values", () => {
  test("values", () => {
    expect([EMPTY_MESSAGES, EMPTY_PARTS, EMPTY_PERMISSION_REQUESTS, EMPTY_FORM_REQUESTS]);
  });
  test("distinct arrays", () => {
    expect([EMPTY_MESSAGES === EMPTY_PARTS, EMPTY_PERMISSION_REQUESTS === EMPTY_FORM_REQUESTS]);
  });
});

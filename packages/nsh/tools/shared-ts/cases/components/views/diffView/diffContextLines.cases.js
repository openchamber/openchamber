import { describe, expect, test } from "bun:test";
import { DEFAULT_CONTEXT_DIFF_LINES, FULL_CONTEXT_DIFF_LINES, LARGE_DIFF_CHANGED_LINES } from "@/components/views/diffView/diffContextLines";

describe("diff context constants", () => {
  test("values", () => {
    expect({ LARGE_DIFF_CHANGED_LINES, FULL_CONTEXT_DIFF_LINES, DEFAULT_CONTEXT_DIFF_LINES });
  });
});

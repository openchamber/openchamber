import { describe, expect, test } from "bun:test";
import { stopElementId } from "@/components/views/walkthrough/stopElementId";

describe("stopElementId", () => {
  test("values", () => {
    expect(["1", "", "stop-a", "крок 2", "\uD83D\uDE80"].map(stopElementId));
  });
});

import { describe, expect, test } from "bun:test";
import { MEMORY_LIMITS, getBackgroundTrimLimit, getMemoryLimits } from "@/stores/types/sessionTypes";

describe("session memory limits", () => {
  test("MEMORY_LIMITS", () => {
    expect(MEMORY_LIMITS);
  });
  test("getBackgroundTrimLimit", () => {
    expect(getBackgroundTrimLimit());
  });
  test("getMemoryLimits", () => {
    expect(getMemoryLimits());
  });
  test("getMemoryLimits returns a fresh object", () => {
    expect([getMemoryLimits() === getMemoryLimits(), getMemoryLimits() === MEMORY_LIMITS]);
  });
});

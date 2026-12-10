import { describe, expect, test } from "bun:test";
import { BUSY_DOT_PHASE_COUNT, busyDotPhase } from "@/components/ui/busyDotPhase";

describe("BUSY_DOT_PHASE_COUNT", () => {
  test("value", () => {
    expect(BUSY_DOT_PHASE_COUNT);
  });
});

describe("busyDotPhase", () => {
  test("steps 0 to 11", () => {
    expect(Array.from({ length: 12 }, (_, step) => busyDotPhase(step)));
  });
  test("large step", () => {
    expect(busyDotPhase(1000003));
  });
  test("negative step", () => {
    expect(busyDotPhase(-1));
  });
  test("fractional step", () => {
    expect(busyDotPhase(1.5));
  });
  test("NaN step", () => {
    expect(busyDotPhase(Number.NaN));
  });
});

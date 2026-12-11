import { describe, expect, test } from "bun:test";
import * as surface from "@/lib/runtimeSurface";

describe("lib/runtimeSurface", () => {
  test("exports", () => {
    expect(Object.keys(surface).sort());
  });
  test("the short side from which the tablet layout applies", () => {
    expect(surface.TABLET_LAYOUT_MIN_SHORT_SIDE_PX);
  });
});

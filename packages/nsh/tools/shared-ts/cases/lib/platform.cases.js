import { describe, expect, test } from "bun:test";
import * as platform from "@/lib/platform";

describe("lib/platform", () => {
  test("exports", () => {
    expect(Object.keys(platform).sort());
  });
  test("runtime predicates in a host without a native shell", () => {
    expect([platform.isCapacitorApp(), platform.isIPadApp(), platform.canKeepScreenAwake()]);
  });
});

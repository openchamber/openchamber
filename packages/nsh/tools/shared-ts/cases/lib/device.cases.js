import { describe, expect, test } from "bun:test";
import * as device from "@/lib/device";

describe("lib/device", () => {
  test("exports", () => {
    expect(Object.keys(device).sort());
  });
});

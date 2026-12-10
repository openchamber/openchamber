import { describe, expect, test } from "bun:test";
import { getEditModeColors } from "@/lib/permissions/editModeColors";

describe("getEditModeColors", () => {
  test("full", () => {
    expect(getEditModeColors("full"));
  });
  test("allow", () => {
    expect(getEditModeColors("allow"));
  });
  test("other modes", () => {
    expect(["ask", "deny", "", "FULL"].map((mode) => getEditModeColors(mode)));
  });
  test("null and undefined", () => {
    expect([getEditModeColors(null), getEditModeColors(undefined), getEditModeColors()]);
  });
  test("fresh object each call", () => {
    expect(getEditModeColors("full") === getEditModeColors("full"));
  });
});

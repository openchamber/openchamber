import { describe, expect, test } from "bun:test";
import { COLOR_PRESETS, isHexColor } from "@/lib/colorPresets";

describe("COLOR_PRESETS", () => {
  test("value", () => {
    expect(COLOR_PRESETS);
  });
  test("all presets are hex", () => {
    expect(COLOR_PRESETS.map(isHexColor));
  });
});

describe("isHexColor", () => {
  test("valid", () => {
    expect(["#000000", "#ffffff", "#ABCDEF", "#aBc123"].map(isHexColor));
  });
  test("invalid", () => {
    expect(["", "#fff", "#fffffff", "ffffff", "#gggggg", " #ffffff", "#ffffff ", `#ffffff
`, "#ffff ff"].map(isHexColor));
  });
});

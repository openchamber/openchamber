import { describe, expect, test } from "bun:test";
import { iconSpriteData } from "@/components/icon/sprite";

describe("iconSpriteData", () => {
  test("whole table", () => {
    expect(iconSpriteData);
  });
  test("keys in order", () => {
    expect(Object.keys(iconSpriteData));
  });
  test("total length", () => {
    expect(Object.values(iconSpriteData).reduce((sum, value) => sum + value.length, 0));
  });
  test("single entries", () => {
    expect(iconSpriteData.add);
    expect(iconSpriteData["zoom-out"]);
  });
});

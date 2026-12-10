import { describe, expect, test } from "bun:test";
import { DIRECTIONAL_ICONS } from "@/components/icon/directionalIcons";

describe("DIRECTIONAL_ICONS", () => {
  test("set", () => {
    expect(DIRECTIONAL_ICONS);
  });
  test("size", () => {
    expect(DIRECTIONAL_ICONS.size);
  });
  test("membership", () => {
    expect(DIRECTIONAL_ICONS.has("arrow-left"));
    expect(DIRECTIONAL_ICONS.has("send-plane-2"));
    expect(DIRECTIONAL_ICONS.has("add"));
    expect(DIRECTIONAL_ICONS.has(""));
  });
});

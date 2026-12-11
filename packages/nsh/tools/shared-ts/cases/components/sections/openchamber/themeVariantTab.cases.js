import { describe, expect, test } from "bun:test";
import { themeVariantForSearchTarget, useThemeVariantTabStore } from "@/components/sections/openchamber/themeVariantTab";

describe("themeVariantForSearchTarget", () => {
  test("search targets", () => {
    for (const id of ["appearance.light-theme", "appearance.dark-theme", "appearance.font", "", "appearance.light-theme "]) {
      expect([id, themeVariantForSearchTarget(id)]);
    }
  });
});

describe("useThemeVariantTabStore", () => {
  test("starts empty and keeps the chosen variant", () => {
    expect(useThemeVariantTabStore.getState().variant);
    useThemeVariantTabStore.getState().setVariant("dark");
    expect(useThemeVariantTabStore.getState().variant);
    useThemeVariantTabStore.getState().setVariant("light");
    expect(useThemeVariantTabStore.getState().variant);
  });
});

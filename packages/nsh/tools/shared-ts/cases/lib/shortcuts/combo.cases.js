import { expect, test } from "bun:test";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";

test("display the same sequence with native modifier labels", () => {
  expect(["macos", "windows", "other"].map(platform => formatShortcutOnPlatform("mod+k shift+a", "", platform)))
    .toEqual(["⌘ + K, ⇧ + A", "Ctrl + K, Shift + A", "Ctrl + K, Shift + A"]);
});

test("unassigned shortcuts use the supplied label", () => {
  expect(formatShortcutOnPlatform("__unassigned__", "", "macos")).toBe("");
});

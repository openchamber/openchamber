import { describe, expect, test } from "bun:test";
import { MOBILE_TREE_GEOMETRY } from "@/apps/mobileSidebar/mobileSidebarGeometry";

describe("MOBILE_TREE_GEOMETRY", () => {
  test("shape", () => {
    expect(MOBILE_TREE_GEOMETRY);
    expect(MOBILE_TREE_GEOMETRY.base);
  });
  for (const depth of [0, 1, 2, 5, -1, 0.5, 100]) {
    test(`depth ${depth}`, () => {
      expect(MOBILE_TREE_GEOMETRY.slotLeft(depth));
      expect(MOBILE_TREE_GEOMETRY.textLeft(depth));
      expect(MOBILE_TREE_GEOMETRY.detailedLeft(depth));
    });
  }
});

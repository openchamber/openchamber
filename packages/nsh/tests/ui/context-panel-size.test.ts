import { expect, test } from "nsh/test";

import { clampContextZoneSize, draggedTreeWidth } from "../../src/ui/context-panel-size";

test("a dragged file tree never gets a negative width when the other side's saved size exceeds the row", () => {
  expect(draggedTreeWidth(260, -100)).toBe(1);
  expect(draggedTreeWidth(260, 180)).toBe(180);
  expect(draggedTreeWidth(900, 1200)).toBe(480);
  expect(draggedTreeWidth(260)).toBe(260);
});

test("a dragged zone keeps the minimum it will be saved with, so it does not jump on release", () => {
  expect(clampContextZoneSize(900, false, 280)).toBe(320);
  expect(clampContextZoneSize(100, false, -100)).toBe(320);
  expect(clampContextZoneSize(900, false, 1000)).toBe(680);
  expect(clampContextZoneSize(900, true, 120)).toBe(160);
});

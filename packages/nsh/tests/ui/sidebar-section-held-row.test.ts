import type { MouseEvent, ViewRef } from "nsh";
import { afterEach, beforeEach, expect, jest, test } from "bun:test";

import { createHeldRow } from "../../src/ui/sidebar-section-held-row";

const at = (x: number, y: number): MouseEvent => ({
  position: { x, y },
  pagePosition: { x, y },
  modifiers: { control: false, alt: false, shift: false, platform: false, function: false },
  pressedButton: null,
  button: null,
  pointerType: "mouse",
  pressure: 0,
  tiltX: 0,
  tiltY: 0,
});

const settle = () => jest.advanceTimersByTime(5);

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

function chosen() {
  const calls: string[] = [];
  const view: ViewRef = {
    focus: () => calls.push("focus"),
    blur: () => calls.push("blur"),
    clearSelection() {}, selectAll() {}, reveal() {}, animateLayout() {},
    measure: async () => null,
  };
  const row = createHeldRow();
  row.pointer(at(666, 249));
  row.hold("running", view);
  return { row, calls };
}

test("a row whose menu moved from under a resting pointer stays held and takes its focus back", () => {
  const { row, calls } = chosen();
  row.leave("running", at(666, 249));
  row.focusOut("running");
  settle();
  expect(row.isHeld("running")).toBe(true);
  expect(calls).toEqual(["focus"]);
  row.pointer(at(669, 252));
  expect(row.isHeld("running")).toBe(false);
  expect(calls).toEqual(["focus", "blur"]);
});

test("a pointer that leaves the row by itself ends the hold and moves no focus", () => {
  const { row, calls } = chosen();
  row.leave("running", at(700, 400));
  row.focusOut("running");
  settle();
  expect(row.isHeld("running")).toBe(false);
  expect(calls).toEqual([]);
});

test("the arrows take the highlight away from a held row", () => {
  const { row, calls } = chosen();
  row.leave("running", at(666, 249));
  row.focusOut("running");
  settle();
  row.focusOut("running");
  expect(row.isHeld("running")).toBe(false);
  row.pointer(at(669, 252));
  expect(calls).toEqual(["focus"]);
});

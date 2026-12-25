import { describe, expect, test } from "bun:test";

import { hintPath } from "../../src/ui/hint-path";

const trigger = { x: 30, y: 100, width: 220, height: 20 };
const hint = { x: 258, y: 60, width: 200, height: 100 };
const from = { x: 200, y: 110 };

describe("hintPath", () => {
  test("the gap between the row and its hint keeps the hint, even for a still pointer", () => {
    expect(hintPath({ x: 250, y: 110 }, { x: 254, y: 110 }, trigger, hint)).toBe("held");
    expect(hintPath({ x: 250, y: 110 }, { x: 254, y: 150 }, trigger, hint)).toBe("away");
  });

  test("a fast pointer that lands on the hint keeps it", () => {
    expect(hintPath({ x: 300, y: 120 }, { x: 300, y: 120 }, trigger, hint)).toBe("held");
  });

  test("a pointer over the row's buttons is on its way only while it goes to the hint", () => {
    expect(hintPath(from, { x: 220, y: 105 }, trigger, hint)).toBe("toward");
    expect(hintPath(from, { x: 190, y: 110 }, trigger, hint)).toBe("away");
    expect(hintPath(from, { x: 202, y: 135 }, trigger, hint)).toBe("away");
  });

  test("a hint on the left is reached the same way", () => {
    const left = { ...hint, x: -178 };
    expect(hintPath({ x: 30, y: 110 }, { x: 26, y: 110 }, trigger, left)).toBe("held");
    expect(hintPath({ x: 80, y: 110 }, { x: 60, y: 108 }, trigger, left)).toBe("toward");
    expect(hintPath({ x: 80, y: 110 }, { x: 90, y: 110 }, trigger, left)).toBe("away");
  });
});

import { describe, expect, test } from "nsh/test";

import { rowReveal, rowsHeight } from "../../src/ui/model-picker-rows";

const rows = [{ kind: "header" as const, spaced: false }, ...Array.from({ length: 30 }, () => ({ kind: "model" as const }))];
const viewport = { offset: 0, height: 400, covered: 0 };

describe("revealing a picker row", () => {
  test("a row in view keeps the list where it is, so its section header stays", () => {
    expect(rowReveal(rows, 3, viewport)).toBe(null);
  });

  test("a row below the view comes to its end, one above to its start", () => {
    expect(rowReveal(rows, 20, viewport)).toBe("end");
    expect(rowReveal(rows, 2, { ...viewport, offset: 200 })).toBe("start");
  });

  test("a row under the pinned caption counts as above the view", () => {
    const offset = rowsHeight(rows.slice(0, 5));
    expect(rowReveal(rows, 5, { ...viewport, offset })).toBe(null);
    expect(rowReveal(rows, 5, { ...viewport, offset, covered: 32 })).toBe("start");
  });
});

import { expect, test } from "bun:test";

import { undo } from "../../src/web/page/laid-out";

const asIs = (at: number) => at;

test("a moved box is read at its layout place", () => {
  const back = undo(asIs, 109, { from: 50, move: 9, scale: 1 });
  expect([109, 149].map(back)).toEqual([100, 140]);
});

test("a box scaled from its middle keeps its layout size", () => {
  const back = undo(asIs, 125, { from: 50, move: 0, scale: 0.5 });
  expect([125, 175].map(back)).toEqual([100, 200]);
});

test("moves add up from the outside in", () => {
  const drawer = undo(asIs, -390, { from: 195, move: -390, scale: 1 });
  const row = undo(drawer, -370, { from: 10, move: 4, scale: 2 });
  expect(drawer(-390)).toBe(0);
  expect(row(-370)).toBe(26);
  expect(row(-330) - row(-370)).toBe(20);
});

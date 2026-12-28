import { expect, test } from "nsh/test";

import { roomBelowRows, terminalLineHeight } from "../../src/ui/terminal-line-height";

test("a terminal row is React's height on whole device pixels", () => {
  expect(terminalLineHeight(14, 1)).toBe(19);
  expect(terminalLineHeight(14, 2)).toBe(19);
  expect(Math.abs(terminalLineHeight(14, 1.5) * 1.5 - 29) < 1e-6).toBe(true);
  expect(Math.abs(terminalLineHeight(14, 1.25) * 1.25 - 24) < 1e-6).toBe(true);
});

test("a height that fits its rows exactly leaves no room below them", () => {
  const row = terminalLineHeight(14, 1.5);
  const exact = Math.fround(418 / 1.5) - 8;
  expect(exact % row > 19).toBe(true);
  expect(roomBelowRows(exact, row) < 0.01).toBe(true);
  expect(Math.abs(roomBelowRows(209 / 1.5, row) - 6 / 1.5) < 1e-6).toBe(true);
  expect(roomBelowRows(0, row)).toBe(0);
});

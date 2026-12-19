import { expect, test } from "nsh/test";
import { expectReactBox, matchesReactHeight } from "./react-box";

test("only fractional React height differences pass", () => {
  for (const [actual, expected] of [[199, 198.984375], [372, 372.1875], [122, 121.796875], [10, 10.984375]]) {
    expectReactBox({ height: actual }, { height: expected });
  }
  for (const [actual, expected] of [[10, 11], [11, 10], [152, 102], [36, 18], [undefined, 0], [Number.NaN, 0]]) {
    expect(matchesReactHeight(actual, expected)).toBe(false);
  }
});

test("rounding never excuses a missing fill, a different width or a missing box", () => {
  for (const actual of [{ height: 12, fill: null, width: 10 }, { height: 12, fill: "#fff", width: 9.9 }, { fill: "#fff", width: 10 }]) {
    let failed = false;
    try {
      expectReactBox(actual, { height: 12.25, fill: "#fff", width: 10 });
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
  }
});

import { expect, test } from "nsh/test";
import { expectReactBox, matchesReactColor, matchesReactHeight, reactColorSteps } from "./react-box";

test("only fractional React height differences pass", () => {
  for (const [actual, expected] of [[199, 198.984375], [372, 372.1875], [122, 121.796875], [10, 10.984375]]) {
    expectReactBox({ height: actual }, { height: expected });
  }
  for (const [actual, expected] of [[10, 11], [11, 10], [152, 102], [36, 18], [undefined, 0.5], [null, 18], [0, null], [Number.NaN, 0]]) {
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

test("a box React drew without height may have no frame", () => {
  expectReactBox({ id: "a", height: undefined }, { id: "a", height: 0 });
  expectReactBox({ id: "a", height: null }, { id: "a", height: 0 });
  for (const actual of [{ id: "a", height: null, fill: null }, { id: "a", fill: "#fff" }]) {
    let failed = false;
    try {
      expectReactBox(actual, { id: "a", height: 0, fill: "#fff" });
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
  }
});

test("a translucent color matches as the canvas stores it; alpha and opaque colors match exactly", () => {
  for (const [actual, expected] of [["#2625210a", "#1a1a1a0a"], ["#f7f6f44d", "#f8f5f54d"], ["#120F0E80", "#12100e80"], ["#ffffff", "#ffffffff"]]) {
    expectReactBox({ fill: actual }, { fill: expected });
  }
  for (const [actual, expected] of [["#da7c47ff", "#da7e49ff"], ["#e6e2de99", "#e4e1de99"], ["#2625210a", "#2625210b"], [null, "#00000000"], ["#00000000", null], ["#fff", "#ffffff"]]) {
    expect(matchesReactColor(actual, expected)).toBe(false);
  }
  expect(reactColorSteps("#f4f3f1ff", "#faf9f7ff")).toBe(6);
  expect(reactColorSteps("#ffffff05", "#ffffff06")).toBe(1);
  expect(reactColorSteps("#ffffff", null)).toBe(null);
});

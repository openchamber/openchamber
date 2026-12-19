import { expect } from "nsh/test";

type Box = { height?: number | null };

export function matchesReactHeight(actual: Box["height"], expected: Box["height"]) {
  return actual != null && expected != null && Math.abs(actual - expected) < 1;
}

export function expectReactBox<A extends Box, E extends Box>(actual: A, expected: E) {
  if (matchesReactHeight(actual.height, expected.height)) {
    expect({ ...actual, height: expected.height }).toEqual(expected);
  } else {
    expect(actual).toEqual(expected);
  }
}

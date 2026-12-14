import { expect, test } from "nsh/test";

import { isRootScrollTarget, resetRootScroll } from "../../../src/ported/hooks/useRootScrollLock";

test("resets both axes immediately", () => {
  const destinations: Array<{ x?: number; y?: number; animated?: boolean }> = [];
  const root = { scrollTo: (destination: typeof destinations[number]) => { destinations.push(destination); } };
  expect(resetRootScroll(root, { x: 12, y: 48 })).toBe(true);
  expect(destinations).toEqual([{ x: 0, y: 0, animated: false }]);
});

test("does not reset a root already at zero", () => {
  const root = { scrollTo: () => { throw new Error("An idle root should not scroll"); } };
  expect(resetRootScroll(root, { x: 0, y: 0 })).toBe(false);
});

test("recognises only the registered root scroll surface", () => {
  const root = { scrollTo: () => undefined };
  const timeline = { scrollTo: () => undefined };
  expect(isRootScrollTarget(root, root)).toBe(true);
  expect(isRootScrollTarget(timeline, root)).toBe(false);
  expect(isRootScrollTarget(null, null)).toBe(false);
});

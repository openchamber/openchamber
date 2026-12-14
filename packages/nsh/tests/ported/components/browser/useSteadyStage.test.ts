import { expect, test } from "nsh/test";

import { pageWidthAtStart, pinnedPageWidth } from "../../../../src/ported/components/browser/useSteadyStage";

test("holds the resting width as the stage shrinks", () => {
  expect(pinnedPageWidth(null, 900, 640)).toBe(900);
  expect(pinnedPageWidth(900, 900, 320)).toBe(900);
});

test("resizes only when the stage catches up with the pinned width", () => {
  const first = pinnedPageWidth(null, 900, 910.4);
  expect(first).toBe(1151);
  expect(pinnedPageWidth(first, 900, 1000)).toBe(first);
  expect(pinnedPageWidth(first, 900, 1151)).toBe(first);
  expect(pinnedPageWidth(first, 900, 1152)).toBe(1392);
});

test("takes the final width immediately for known zone growth", () => {
  expect(pageWidthAtStart(902, 916, 1106)).toBe(1092);
});

test("holds the page width for shrinking, unchanged or unknown zone sizes", () => {
  expect(pageWidthAtStart(1092, 1106, 916)).toBe(1092);
  expect(pageWidthAtStart(902, 916, 916)).toBe(902);
  expect(pageWidthAtStart(902, null, 916)).toBe(902);
  expect(pageWidthAtStart(902, 916, null)).toBe(902);
});

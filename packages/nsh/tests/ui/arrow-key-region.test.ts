import { expect, test } from "nsh/test";

import { arrowKeyRegion, arrowKeyRegionPressed, pressArrowKeyRegion } from "../../src/ui/arrow-key-region";
import type { Region } from "../../src/ui/arrow-key-region";

test("a press inside a kept panel body counts for the panel that shows it now", () => {
  const left = arrowKeyRegion();
  const right = arrowKeyRegion();
  let home = left;
  const body: Region = { shown: () => true, within: () => home };
  pressArrowKeyRegion(left);
  pressArrowKeyRegion(body);
  expect(arrowKeyRegionPressed(body)).toBe(true);
  home = right;
  expect(arrowKeyRegionPressed(body)).toBe(false);
  pressArrowKeyRegion(right);
  expect(arrowKeyRegionPressed(body)).toBe(true);
});

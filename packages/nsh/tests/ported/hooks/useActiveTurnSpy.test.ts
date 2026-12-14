import { expect, test } from "nsh/test";

import { activeTurnAt } from "../../../src/ported/hooks/useActiveTurnSpy";
import type { ActiveTurnSnapshot } from "../../../src/ported/hooks/useActiveTurnSpy";

test("selects the final turn across the bottom spacer before it crosses the reading line", () => {
  expect(activeTurnAt({
    contentHeight: 1_000, offsetY: 870, viewportHeight: 100,
    turns: [{ turnId: "previous", contentTop: 750 }, { turnId: "final", contentTop: 990 }],
  })).toBe("final");
});

test("selects the turn covering the middle of the viewport, not the preceding sliver", () => {
  expect(activeTurnAt({
    contentHeight: 5_000, offsetY: 1_000, viewportHeight: 800,
    turns: [{ turnId: "previous", contentTop: 500 }, { turnId: "next", contentTop: 1_120 }],
  })).toBe("next");
});

test("keeps the same active turn until the next start crosses the reading line", () => {
  const snapshot: ActiveTurnSnapshot = {
    contentHeight: 8_000, offsetY: 2_000, viewportHeight: 600,
    turns: [{ turnId: "first", contentTop: 0 }, { turnId: "second", contentTop: 2_900 }],
  };
  expect([2_000, 2_400, 2_700].map((offsetY) => activeTurnAt({ ...snapshot, offsetY }))).toEqual(["first", "first", "second"]);
});

test("falls back to the first row at the top, and returns no turn before rows arrive", () => {
  const snapshot: ActiveTurnSnapshot = {
    contentHeight: 3_000, offsetY: 0, viewportHeight: 600,
    turns: [{ turnId: "first", contentTop: 400 }, { turnId: "second", contentTop: 1_500 }],
  };
  expect(activeTurnAt(snapshot)).toBe("first");
  expect(activeTurnAt({ ...snapshot, turns: [] })).toBeNull();
});

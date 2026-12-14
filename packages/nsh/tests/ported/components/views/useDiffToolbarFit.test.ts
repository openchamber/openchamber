import { describe, expect, test } from "nsh/test";

import { DIFF_TOOLBAR_MENU_STEPS, fitToolbar } from "../../../../src/ported/components/views/useDiffToolbarFit";
import type { ToolbarFitTarget, ToolbarMeasurement } from "../../../../src/ported/components/views/useDiffToolbarFit";

const compactWalkthrough = "data-diff-toolbar-compact-walkthrough";
const compact = "data-diff-toolbar-compact";
const overflow = DIFF_TOOLBAR_MENU_STEPS.walkthrough;
const measureDiff = (steps: readonly string[]) => steps.includes(compact) ? (steps.includes(overflow) ? 302 : 330)
  : steps.includes(compactWalkthrough) ? 450 : 520;

function target(measure: ToolbarFitTarget["measure"]) {
  let applied: readonly string[] = [];
  const adapter: ToolbarFitTarget = { measure, apply: (steps) => { applied = steps; }, observe: () => () => {} };
  return { adapter, applied: () => applied };
}

function withWidth(availableWidth: number, clipped: (steps: readonly string[]) => boolean = () => false) {
  return target((steps): ToolbarMeasurement => ({
    availableWidth, contentWidth: measureDiff(steps),
    text: [{ width: 80, intrinsicWidth: clipped(steps) ? 120 : 80, triggerWidth: 80, ceilingUnit: 16 }],
  }));
}

describe("fitToolbar", () => {
  test("restores labels as width returns and only moves Walkthrough to the menu on overflow", () => {
    for (const [width, steps] of [
      [600, []], [480, [compactWalkthrough]], [400, [compactWalkthrough, compact]],
      [310, [compactWalkthrough, compact, overflow]], [330, [compactWalkthrough, compact]], [600, []],
    ] as const) {
      const fit = withWidth(width);
      fitToolbar(fit.adapter);
      expect(fit.applied()).toEqual(steps);
    }
  });

  test("protects a clipped picker until labels are compact, then requires actual overflow", () => {
    for (const [clipped, steps] of [
      [(active: readonly string[]) => active.length === 0, [compactWalkthrough]],
      [() => true, [compactWalkthrough, compact]],
    ] as const) {
      const fit = withWidth(600, clipped);
      fitToolbar(fit.adapter);
      expect(fit.applied()).toEqual(steps);
    }
  });

  test("supports caller steps and only watches clipping when requested", () => {
    const fit = target((steps) => ({
      availableWidth: 300, contentWidth: [560, 400, 240][steps.length],
      text: [{ width: 40, intrinsicWidth: 120, triggerWidth: 60, ceilingUnit: 8 }],
    }));
    fitToolbar(fit.adapter, { steps: ["one", "two", "three"] });
    expect(fit.applied()).toEqual(["one", "two"]);
  });

  test("preserves Walkthrough label fitting and the picker ceiling at each density", () => {
    const options = { steps: ["compact", "tight", "minimal", "narrow"], clippedText: "picker", clippedTextCeilingRem: 12 };
    for (const [width, unit, trigger, expected] of [
      [() => 40, 16, () => 60, options.steps],
      [(count: number) => count ? 120 : 40, 16, () => 60, ["compact"]],
      [() => 40, 16, () => 192, []],
      [() => 40, 8, (count: number) => count ? 96 : 60, ["compact"]],
    ] as const) {
      const fit = target((steps) => ({
        availableWidth: 600, contentWidth: 600,
        text: [{ width: width(steps.length), intrinsicWidth: 120, triggerWidth: trigger(steps.length), ceilingUnit: unit }],
      }));
      fitToolbar(fit.adapter, options);
      expect(fit.applied()).toEqual(expected);
    }
  });
});

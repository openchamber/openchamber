import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { hydrationSkeletonViewports } from "../../src/ui/hydration-skeleton.states";
import wideBrightDark from "../../units/hydration-skeleton/react.dark.layout.json";
import wideBrightLight from "../../units/hydration-skeleton/react.light.layout.json";
import narrowBrightDark from "../../units/hydration-skeleton/react.narrow-waiting-bright.dark.layout.json";
import narrowBrightLight from "../../units/hydration-skeleton/react.narrow-waiting-bright.light.layout.json";
import narrowDimDark from "../../units/hydration-skeleton/react.narrow-waiting-dim.dark.layout.json";
import narrowDimLight from "../../units/hydration-skeleton/react.narrow-waiting-dim.light.layout.json";
import narrowOffDark from "../../units/hydration-skeleton/react.narrow-waiting-off.dark.layout.json";
import narrowOffLight from "../../units/hydration-skeleton/react.narrow-waiting-off.light.layout.json";
import wideDimDark from "../../units/hydration-skeleton/react.wide-waiting-dim.dark.layout.json";
import wideDimLight from "../../units/hydration-skeleton/react.wide-waiting-dim.light.layout.json";
import wideOffDark from "../../units/hydration-skeleton/react.wide-waiting-off.dark.layout.json";
import wideOffLight from "../../units/hydration-skeleton/react.wide-waiting-off.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";

const unit = "hydration-skeleton";
const toggle = "id:hydration-skeleton-waiting";
const references = {
  light: { narrow: [narrowBrightLight, narrowDimLight, narrowOffLight], wide: [wideBrightLight, wideDimLight, wideOffLight] },
  dark: { narrow: [narrowBrightDark, narrowDimDark, narrowOffDark], wide: [wideBrightDark, wideDimDark, wideOffDark] },
};

function expectLayout(app: App, reference: typeof wideBrightLight) {
  const fixture = app.layout("id:fixture");
  expect(fixture?.width).toBe(reference.root.width);
  expect(fixture?.height).toBe(reference.root.height);
  expectReactBox({ id: "fixture", fill: app.viewStyle("id:fixture")?.backgroundColor ?? null }, { id: "fixture", fill: reference.root.background });

  for (const { testID, bounds, background, effectiveOpacity } of reference.nodes) {
    const selector = `id:${testID}`;
    expect(app.count(selector)).toBe(1);
    const actual = app.layout(selector);
    if (!actual) throw new Error(`Missing bounds for ${testID}`);
    for (const axis of ["x", "y", "width", "height"] as const) {
      const expected = bounds[axis];
      expect({
        testID,
        axis,
        matches: Math.abs(actual[axis] - expected) <= (Number.isInteger(expected) ? 0 : 1),
      }).toEqual({ testID, axis, matches: true });
    }
    const style = app.viewStyle(selector);
    expectReactBox({ testID, fill: style?.backgroundColor ?? null }, { testID, fill: background });
    expect({ testID, opacity: Number(style?.effectiveOpacity?.toFixed(3)) }).toEqual({ testID, opacity: effectiveOpacity });
  }
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const { id, width, height } of hydrationSkeletonViewports) {
    test(`Waiting changes in place and keeps the three ${id} groups in order (${colorScheme})`, async () => {
      const [bright, dim, off] = references[colorScheme][id];
      const app = await openUnit(unit, { width, height, colorScheme, clock: {}, reducedMotion: false }, { interactive: "true" });
      const clock = app.clock!;
      expect(app.accessibility(toggle)?.checked).toBe("true");
      expectLayout(app, bright);
      await clock.runFor(1100);
      expectLayout(app, dim);

      await app.press(toggle);
      expect(app.accessibility(toggle)?.checked).toBe("false");
      expectLayout(app, off);
      await clock.runFor(2100);
      expectLayout(app, off);

      await app.press(toggle);
      expect(app.accessibility(toggle)?.checked).toBe("true");
      expectLayout(app, bright);
      await clock.runFor(1100);
      expectLayout(app, dim);
      await clock.runFor(1000);
      expectLayout(app, bright);
    });
  }
}

for (const state of ["waiting-bright", "waiting-dim"] as const) {
  test(`the capture holds ${state} over later clock beats`, async () => {
    const app = await openUnit(unit, { clock: {}, reducedMotion: false }, { state });
    const clock = app.clock!;
    const dim = state === "waiting-dim";
    if (dim) await clock.runFor(1100);
    const reference = dim ? wideDimLight : wideBrightLight;
    expectLayout(app, reference);
    await clock.runFor(1000);
    expectLayout(app, reference);
  });
}

test("reduced motion keeps a waiting skeleton bright", async () => {
  const app = await openUnit(unit, { clock: {}, reducedMotion: true }, { interactive: "true" });
  await app.clock!.runFor(1100);
  expectLayout(app, wideBrightLight);
});

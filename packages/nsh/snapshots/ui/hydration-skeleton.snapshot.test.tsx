import os from "os";
import { expect, test } from "nsh/test";

import { hydrationSkeletonStates, hydrationSkeletonViewports } from "../../src/ui/hydration-skeleton.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import react from "../../units/hydration-skeleton/react.light.layout.json";

const unit = "hydration-skeleton";

for (const colorScheme of ["light", "dark"] as const) {
  for (const viewport of hydrationSkeletonViewports) {
    for (const state of hydrationSkeletonStates) {
      test(`${unit} ${viewport.id} ${state.id}, ${colorScheme}`, async () => {
        const { width, height } = viewport;
        const app = await openUnit(unit, { width, height, colorScheme, reducedMotion: false }, { state: state.id });
        const matchesPhase = () =>
          Number(app.viewStyle("id:hydration-skeleton")?.opacity?.toFixed(3)) === (state.phase === "dim" ? 0.4 : 1);
        await app.waitUntil(matchesPhase);
        expect(app.layout("id:fixture")?.height).toBe(react.root.height);
        expect(app.layout("id:fixture")?.width).toBe(width);
        if (headless(app)) return;

        await app.setViewport(width, react.root.height);
        expect(app.layout("id:fixture")?.clipped).toBe(false);
        expect(matchesPhase()).toBe(true);
        const suffix = viewport.id === "wide" && state.id === "waiting-bright" ? "" : `.${viewport.id}-${state.id}`;
        await app.screenshot(`units/${unit}/${os.platform()}${suffix}.${colorScheme}.png`);
      });
    }
  }
}

import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit } from "../../tests/helpers/open-unit";
import { FIREWORKS_FROZEN_MS, fireworksStates } from "../../src/ui/fireworks/fireworks.states";

function headless(app: App): boolean {
  try {
    app.workCounts();
    return true;
  } catch {
    return false;
  }
}

for (const state of fireworksStates) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${state.unit} fixture at ${FIREWORKS_FROZEN_MS} ms, ${scheme}`, async () => {
      const app = await openUnit(state.unit, { colorScheme: scheme });
      const fixture = app.layout("id:fixture");
      expect(fixture).not.toBe(null);
      if (!fixture) return;
      await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
      expect(app.layout("id:fixture")?.clipped).toBe(false);
      if (!headless(app)) await app.screenshot(`units/${state.unit}/macos.${scheme}.png`);
    });
  }
}

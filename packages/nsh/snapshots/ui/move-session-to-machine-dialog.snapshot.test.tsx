import os from "os";
import { expect, test } from "nsh/test";

import { moveSessionToMachineDialogStates } from "../../src/ui/move-session-to-machine-dialog.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

const unit = "move-session-to-machine-dialog";

for (const colorScheme of ["light", "dark"] as const) {
  for (const state of moveSessionToMachineDialogStates) {
    test(`${state.id}, ${colorScheme}`, async () => {
      const app = await openUnit(unit, { width: state.width, height: state.height, colorScheme }, { state: state.id });
      const part = state.planError ? "failure" : !state.plan || state.id.endsWith("-unknown-machine") ? "loading" : "branch";
      await app.waitFor(`id:${state.id}-${part}`);
      expect(app.layout(`id:${state.id}`)?.clipped).toBe(false);
      if (headless(app)) return;
      const suffix = state.id === `${unit}-base` ? "" : `.${state.id.slice(unit.length + 1)}`;
      await app.screenshot(`units/${unit}/${os.platform()}${suffix}.${colorScheme}.png`);
    });
  }
}

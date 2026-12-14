import { expect, test } from "nsh/test";

import {
  toolBoundaryAdvance, toolBoundaryId as id, toolBoundaryStates as states,
} from "../../src/ui/tool-part-error-boundary.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`captures all six mounted tool boundary states in ${scheme}`, async () => {
    const app = await openUnit(id, { platform: "linux", colorScheme: scheme, width: 325, height: 64 });
    const hasWindow = !headless(app);
    for (const [index, state] of states.entries()) {
      if (index > 0) await app.host.send(toolBoundaryAdvance);
      const failed = state.error !== null || state.id === "same-key-healthy-child";
      const height = failed ? 64 : 54;
      expect(app.layout(`id:${id}`)?.height).toBe(height);
      if (hasWindow) {
        await app.setViewport(325, height);
        const suffix = index === 0 ? "" : `.${state.id}`;
        await app.screenshot(`units/${id}/linux${suffix}.${scheme}.png`);
      }
    }
  });
}

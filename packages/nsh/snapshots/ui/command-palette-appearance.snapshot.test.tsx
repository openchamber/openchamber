import { expect, test } from "nsh/test";

import { APPEARANCE_UNIT } from "../../src/ui/command-palette-appearance.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`command palette appearance fixture, ${scheme}`, async () => {
    const app = await openUnit(APPEARANCE_UNIT, { colorScheme: scheme });
    await app.waitFor(`id:${APPEARANCE_UNIT}-rtl-toggle-reasoning-traces-label`);
    const bounds = app.layout("id:fixture");
    expect(Boolean(bounds)).toBe(true);
    if (!bounds) return;
    await app.setViewport(Math.ceil(bounds.width), Math.ceil(bounds.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/${APPEARANCE_UNIT}/macos.${scheme}.png`);
  });
}

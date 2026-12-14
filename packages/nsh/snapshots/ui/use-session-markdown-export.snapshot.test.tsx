import { expect, test } from "nsh/test";

import { exportUnit } from "../../src/ui/use-session-markdown-export.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`${exportUnit} fixture, ${scheme}`, async () => {
    const app = await openUnit(exportUnit, { colorScheme: scheme });
    await app.waitFor(`id:${exportUnit}-popup`);
    expect(app.layout(`id:${exportUnit}-popup`)?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/${exportUnit}/macos.${scheme}.png`);
  });
}

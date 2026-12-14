import os from "os";
import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`session-tree-guides fixture, ${scheme}`, async () => {
    const app = await openUnit("session-tree-guides", { colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture || headless(app)) return;

    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    await app.screenshot(`units/session-tree-guides/${os.platform()}.${scheme}.png`);
  });
}

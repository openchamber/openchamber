import os from "os";
import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`submodule-diff-summary fixture, ${scheme}`, async () => {
    const app = await openUnit("submodule-diff-summary", { colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture || headless(app)) return;

    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    await app.screenshot(`units/submodule-diff-summary/${os.platform()}.${scheme}.png`);
  });
}

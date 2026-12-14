import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  test(`FireworksProvider states, ${colorScheme}`, async () => {
    const app = await openUnit("fireworks-context", { platform: "linux", colorScheme });
    await app.waitFor("id:fireworks-context-base-trigger");
    const fixture = app.layout("id:fixture");
    if (!fixture) throw new Error("FireworksProvider fixture did not render");
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/fireworks-context/linux.${colorScheme}.png`);
  });
}

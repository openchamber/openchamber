import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  test(`changed-path-label fixture, ${colorScheme}`, async () => {
    const app = await openUnit("changed-path-label", { colorScheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture")!;
    expect(fixture).not.toBe(null);
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) {
      const os = app.storage()[PROBE_KEY];
      expect(os).toBeTruthy();
      await app.screenshot(`units/changed-path-label/${os}.${colorScheme}.png`);
    }
  });
}

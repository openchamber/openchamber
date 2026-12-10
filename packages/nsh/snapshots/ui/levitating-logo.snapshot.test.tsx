import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit } from "../../tests/helpers/open-unit";
import { levitatingLogoFixture } from "../../src/ui/levitating-logo/levitating-logo.states";

function headless(app: App): boolean {
  try {
    app.workCounts();
    return true;
  } catch {
    return false;
  }
}

for (const scheme of ["light", "dark"] as const) {
  test(`levitating-logo fixture at ${levitatingLogoFixture.frozenAtMs} ms, ${scheme}`, async () => {
    const app = await openUnit("levitating-logo", { colorScheme: scheme, clock: {} });
    app.clock?.pause();
    await app.clock?.runFor(1000);
    await app.clock?.runFor(levitatingLogoFixture.frozenAtMs - 1000);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/levitating-logo/macos.${scheme}.png`);
  });
}

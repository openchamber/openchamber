import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit } from "../../tests/helpers/open-unit";

function headless(app: App): boolean {
  try {
    app.workCounts();
    return true;
  } catch {
    return false;
  }
}

for (const scheme of ["light", "dark"] as const) {
  test(`dropdown-menu fixture, ${scheme}`, async () => {
    const app = await openUnit("dropdown-menu", { colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) {
      await app.hover("id:menu-sub-trigger");
      await app.waitFor("id:menu-sub-item");
      await app.screenshot(`units/dropdown-menu/macos.${scheme}.png`);
    }
  });
}

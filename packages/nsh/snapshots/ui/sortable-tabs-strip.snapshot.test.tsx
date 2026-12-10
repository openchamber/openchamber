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
  test(`sortable tabs fixture, ${scheme}`, async () => {
    const app = await openUnit("sortable-tabs-strip", { colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    await app.screenshot(`units/sortable-tabs-strip/macos.${scheme}.png`);
  });
}

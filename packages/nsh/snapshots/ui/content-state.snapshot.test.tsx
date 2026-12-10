import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit } from "../../tests/helpers/open-unit";

/** Whether the app runs headless: only headless runs count their work. */
function headless(app: App): boolean {
  try {
    app.workCounts();
    return true;
  } catch {
    return false;
  }
}

for (const scheme of ["light", "dark"] as const) {
  test(`content-state fixture, ${scheme}`, async () => {
    const app = await openUnit("content-state", { colorScheme: scheme });
    await app.wait(300);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/content-state/macos.${scheme}.png`);
  });
}

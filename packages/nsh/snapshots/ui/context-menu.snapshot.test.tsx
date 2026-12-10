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
  test(`context-menu fixture, ${scheme}`, async () => {
    const app = await openUnit("context-menu", { colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    await app.rightClick("id:trigger");
    await app.waitFor("id:item-rename");
    await app.wait(300);
    if (!headless(app)) await app.screenshot(`units/context-menu/macos.${scheme}.png`);
  });
}

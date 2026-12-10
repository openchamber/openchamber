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
  test(`mobile-overlay-panel fixture, ${scheme}`, async () => {
    const app = await openUnit("mobile-overlay-panel", { colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/mobile-overlay-panel/macos.${scheme}.png`);
  });
}

test("in a window, Escape in the focused search field closes the panel", async () => {
  const app = await openUnit("mobile-overlay-panel");
  if (headless(app)) return;
  await app.type("label:Search models", "o");
  await app.keyboard.press("escape");
  await app.waitFor("text:Choose a model", { state: "gone" });
});

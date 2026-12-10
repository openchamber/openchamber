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

for (const unit of ["memory-debug", "memory-debug-streaming", "memory-debug-requests"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${unit} fixture, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const fixture = app.layout("id:fixture");
      expect(fixture).not.toBe(null);
      if (!fixture) return;
      await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
      expect(app.layout("id:fixture")?.clipped).toBe(false);
      if (!headless(app)) await app.screenshot(`units/${unit}/macos.${scheme}.png`);
    });
  }
}

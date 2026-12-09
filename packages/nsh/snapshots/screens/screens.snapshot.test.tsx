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

for (const screen of ["chat", "settings"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${screen} screen, ${scheme}`, async () => {
      const app = await openUnit(screen, { colorScheme: scheme, width: 1440, height: 900 });
      expect(app.layout("id:fixture")?.clipped).toBe(false);
      if (!headless(app)) await app.screenshot(`units/${screen}/macos.${scheme}.png`);
    });
  }
}

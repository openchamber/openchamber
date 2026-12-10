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
  test(`update dialog fixture, ${scheme}`, async () => {
    const app = await openUnit("update-dialog", { colorScheme: scheme });
    expect(app.layout("id:update-dialog")).not.toBe(null);
    if (!headless(app)) await app.screenshot(`units/update-dialog/macos.${scheme}.png`);
  });
}

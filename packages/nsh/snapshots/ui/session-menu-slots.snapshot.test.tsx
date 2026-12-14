import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`session menu slots, ${scheme}`, async () => {
    const app = await openUnit("session-menu-slots", { colorScheme: scheme });
    await app.waitFor("id:session-menu-slots-narrow-uk-rename");
    await app.waitFor("id:session-menu-slots-context-open-inner");
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/session-menu-slots/macos.${scheme}.png`);
  });
}

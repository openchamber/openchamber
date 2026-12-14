import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`drafts-here-picker fixture, ${scheme}`, async () => {
    const app = await openUnit("drafts-here-picker", { colorScheme: scheme });
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/drafts-here-picker/macos.${scheme}.png`);
  });
}

import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`use-ssh-confirmation fixture, ${scheme}`, async () => {
    const app = await openUnit("use-ssh-confirmation", { colorScheme: scheme });
    await app.waitFor("id:use-ssh-confirmation-popup");
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/use-ssh-confirmation/macos.${scheme}.png`);
  });
}

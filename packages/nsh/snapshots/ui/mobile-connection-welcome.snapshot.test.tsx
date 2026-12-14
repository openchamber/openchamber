import { test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`mobile-connection-welcome fixture, ${scheme}`, async () => {
    const app = await openUnit("mobile-connection-welcome", { colorScheme: scheme });
    await app.waitFor("id:fixture");
    if (headless(app)) return;
    const fixture = app.layout("id:fixture");
    if (!fixture) throw new Error("Missing mobile connection welcome fixture");
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    await app.screenshot(`units/mobile-connection-welcome/macos.${scheme}.png`);
  });
}

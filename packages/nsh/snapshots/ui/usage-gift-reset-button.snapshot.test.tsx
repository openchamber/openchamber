import { expect, test } from "nsh/test";

import reactDark from "../../units/usage-gift-reset-button/react.dark.layout.json";
import reactLight from "../../units/usage-gift-reset-button/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`usage-gift-reset-button fixture, ${scheme}`, async () => {
    const app = await openUnit("usage-gift-reset-button", { platform: "linux", colorScheme: scheme });
    await app.waitFor("id:usage-gift-reset-button-rtl-tooltip");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/usage-gift-reset-button/linux.${scheme}.png`);
  });
}

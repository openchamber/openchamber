import { expect, test } from "nsh/test";

import reactDark from "../../units/reviewer-chip/react.dark.layout.json";
import reactLight from "../../units/reviewer-chip/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`reviewer-chip fixture, ${scheme}`, async () => {
    const app = await openUnit("reviewer-chip", { colorScheme: scheme });
    await app.waitFor("id:fixture");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/reviewer-chip/macos.${scheme}.png`);
  });
}

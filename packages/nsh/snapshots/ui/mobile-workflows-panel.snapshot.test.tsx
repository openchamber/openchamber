import { expect, test } from "nsh/test";

import reactDark from "../../units/mobile-workflows-panel/react.dark.layout.json";
import reactLight from "../../units/mobile-workflows-panel/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`mobile-workflows-panel fixture, ${scheme}`, async () => {
    const app = await openUnit("mobile-workflows-panel", { platform: "linux", colorScheme: scheme });
    await app.waitFor("id:fixture");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/mobile-workflows-panel/linux.${scheme}.png`);
  });
}

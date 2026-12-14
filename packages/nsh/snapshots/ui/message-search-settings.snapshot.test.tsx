import { expect, test } from "nsh/test";

import reactDark from "../../units/message-search-settings/react.dark.layout.json";
import reactLight from "../../units/message-search-settings/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`message-search-settings fixture, ${scheme}`, async () => {
    const app = await openUnit("message-search-settings", { platform: "linux", colorScheme: scheme });
    await app.waitFor("text:Search is off. Nothing is indexed.");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/message-search-settings/linux.${scheme}.png`);
  });
}

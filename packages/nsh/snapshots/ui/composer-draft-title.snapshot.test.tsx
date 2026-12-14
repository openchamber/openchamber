import { expect, test } from "nsh/test";

import reactDark from "../../units/composer-draft-title/react.dark.layout.json";
import reactLight from "../../units/composer-draft-title/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`composer-draft-title fixture, ${colorScheme}`, async () => {
    const app = await openUnit("composer-draft-title", { colorScheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/composer-draft-title/macos.${colorScheme}.png`);
  });
}

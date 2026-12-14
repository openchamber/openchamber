import os from "os";
import { expect, test } from "nsh/test";

import reactDark from "../../units/background-shells-strip/react.dark.layout.json";
import reactLight from "../../units/background-shells-strip/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`background-shells-strip fixture, ${scheme}`, async () => {
    const app = await openUnit("background-shells-strip", { colorScheme: scheme });
    await app.waitFor("id:fixture");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/background-shells-strip/${os.platform()}.${scheme}.png`);
  });
}

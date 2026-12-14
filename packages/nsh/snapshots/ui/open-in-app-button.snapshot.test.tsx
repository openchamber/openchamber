import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { unit } from "../../src/ui/open-in-app-button.states";
import reactDark from "../../units/open-in-app-button/react.dark.layout.json";
import reactLight from "../../units/open-in-app-button/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`open-in-app-button fixture, ${scheme}`, async () => {
    const app = await openUnit(unit, { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor(`id:${unit}-base`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    const os = app.storage()[PROBE_KEY]?.split("\n").find((call) => call.startsWith("platform:"))?.slice("platform:".length);
    expect(os).toBeTruthy();
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/open-in-app-button/${os}.${scheme}.png`);
  });
}

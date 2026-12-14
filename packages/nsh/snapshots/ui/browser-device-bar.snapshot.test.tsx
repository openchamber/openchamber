import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/browser-device-bar/react.dark.layout.json";
import reactLight from "../../units/browser-device-bar/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`browser-device-bar fixture, ${scheme}`, async () => {
    const app = await openUnit("browser-device-bar", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:browser-device-bar-open-preset-item-iphone-se");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/browser-device-bar/${os}.${scheme}.png`);
  });
}

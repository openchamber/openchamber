import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/app-startup-overlay/react.dark.layout.json";
import reactLight from "../../units/app-startup-overlay/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`app-startup-overlay fixture, ${scheme}`, async () => {
    const app = await openUnit("app-startup-overlay", { platform: "linux", colorScheme: scheme, reducedMotion: true }, { reportPlatform: "true" });
    await app.waitFor("id:app-startup-overlay-narrow-slow", { timeout: 15_000 });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/app-startup-overlay/${os}.${scheme}.png`);
  }, 25_000);
}

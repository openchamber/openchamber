import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/mobile-session-state-badges/react.dark.layout.json";
import reactLight from "../../units/mobile-session-state-badges/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`mobile-session-state-badges fixture, ${scheme}`, async () => {
    const app = await openUnit("mobile-session-state-badges", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    if (!fixture || headless(app)) return;
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/mobile-session-state-badges/${os}.${scheme}.png`);
  });
}

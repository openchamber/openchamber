import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/outbound-proxy-settings/react.dark.layout.json";
import reactLight from "../../units/outbound-proxy-settings/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`outbound-proxy-settings fixture, ${scheme}`, async () => {
    const app = await openUnit("outbound-proxy-settings", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:outbound-proxy-settings-empty-save");
    // The states appear after the locale loads, so openUnit could not fit the window to them.
    await app.setViewport(1280, Math.max(800, Math.ceil(app.layout("id:fixture")?.height ?? 0)));
    await app.waitFor("id:outbound-proxy-settings-rtl-save");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/outbound-proxy-settings/${os}.${scheme}.png`);
  });
}

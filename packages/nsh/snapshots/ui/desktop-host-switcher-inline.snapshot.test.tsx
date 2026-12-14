import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { desktopHostSwitcherInlineBase } from "../../src/ui/desktop-host-switcher-inline.states";
import reactDark from "../../units/desktop-host-switcher-inline/react.dark.layout.json";
import reactLight from "../../units/desktop-host-switcher-inline/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`desktop-host-switcher-inline fixture, ${scheme}`, async () => {
    const app = await openUnit("desktop-host-switcher-inline", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor(`id:${desktopHostSwitcherInlineBase}`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/desktop-host-switcher-inline/${os}.${scheme}.png`);
  });
}

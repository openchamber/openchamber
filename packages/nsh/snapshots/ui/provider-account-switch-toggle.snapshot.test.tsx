import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { providerAccountSwitchToggleId } from "../../src/ui/provider-account-switch-toggle.states";
import reactDark from "../../units/provider-account-switch-toggle/react.dark.layout.json";
import reactLight from "../../units/provider-account-switch-toggle/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`provider-account-switch-toggle fixture, ${scheme}`, async () => {
    const app = await openUnit("provider-account-switch-toggle", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor(`id:${providerAccountSwitchToggleId("off")}`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/provider-account-switch-toggle/${os}.${scheme}.png`);
  });
}

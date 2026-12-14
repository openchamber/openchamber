import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { permissionButtonIds } from "../../src/ui/permission-auto-accept-button.states";
import reactDark from "../../units/permission-auto-accept-button/react.dark.layout.json";
import reactLight from "../../units/permission-auto-accept-button/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`permission-auto-accept-button fixture, ${scheme}`, async () => {
    const app = await openUnit("permission-auto-accept-button", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor(`id:${permissionButtonIds.pluginMissing}-tooltip`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/permission-auto-accept-button/${os}.${scheme}.png`);
  });
}

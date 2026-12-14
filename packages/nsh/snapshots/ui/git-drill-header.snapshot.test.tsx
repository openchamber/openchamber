import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/git-drill-header/react.dark.layout.json";
import reactLight from "../../units/git-drill-header/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`git-drill-header fixture, ${scheme}`, async () => {
    const app = await openUnit("git-drill-header", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:git-drill-header-focus-back-tooltip");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    const platform = () => app.storage()[PROBE_KEY]?.match(/^platform:(\w+)$/m)?.[1];
    await app.waitUntil(() => platform() !== undefined);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/git-drill-header/${platform()}.${scheme}.png`);
  });
}

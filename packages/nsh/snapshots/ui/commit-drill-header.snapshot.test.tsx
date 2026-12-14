import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/commit-drill-header/react.dark.layout.json";
import reactLight from "../../units/commit-drill-header/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`commit-drill-header fixture, ${scheme}`, async () => {
    const app = await openUnit("commit-drill-header", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:commit-drill-header-base-copy");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].split("\n")[0]?.slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/commit-drill-header/${os}.${scheme}.png`);
  });
}

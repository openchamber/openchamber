import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/status-row-container/react.dark.layout.json";
import reactLight from "../../units/status-row-container/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`status-row-container fixture, ${scheme}`, async () => {
    const app = await openUnit("status-row-container", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitUntil(() => app.shows("id:status-row-container-background-frame"));
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/status-row-container/${os}.${scheme}.png`);
  });
}

import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/context-rail-usage/react.dark.layout.json";
import reactLight from "../../units/context-rail-usage/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`context-rail-usage fixture, ${scheme}`, async () => {
    const app = await openUnit("context-rail-usage", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitUntil(() => app.texts().some((text) => text.startsWith("تم ضغط السياق.")));
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    if (!fixture || headless(app)) return;
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/context-rail-usage/${os}.${scheme}.png`);
  });
}

import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/tool-part/react.dark.layout.json";
import reactLight from "../../units/tool-part/react.light.layout.json";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`tool-part fixture, ${scheme}`, async () => {
    const app = await openUnit("tool-part", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/tool-part/${os}.${scheme}.png`);
  });
}

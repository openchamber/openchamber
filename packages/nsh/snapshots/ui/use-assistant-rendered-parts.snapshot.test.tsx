import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/use-assistant-rendered-parts/react.dark.layout.json";
import reactLight from "../../units/use-assistant-rendered-parts/react.light.layout.json";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`assistant rendered parts fixture, ${scheme}`, async () => {
    const app = await openUnit("use-assistant-rendered-parts", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, reference.root.width)), Math.ceil(Math.max(fixture.height, reference.root.height)));
    await app.screenshot(`units/use-assistant-rendered-parts/${os}.${scheme}.png`);
  });
}

import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/link-prompt/react.dark.layout.json";
import reactLight from "../../units/link-prompt/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`link-prompt fixture, ${scheme}`, async () => {
    const app = await openUnit("link-prompt", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:link-prompt-rtl-confirm");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const [platform] = app.storage()[PROBE_KEY].split("\n", 1);
    const os = platform.slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/link-prompt/${os}.${scheme}.png`);
  });
}

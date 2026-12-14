import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/fade-in-on-reveal/react.dark.layout.json";
import reactLight from "../../units/fade-in-on-reveal/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`fade-in-on-reveal fixture, ${scheme}`, async () => {
    const app = await openUnit("fade-in-on-reveal", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    await app.waitUntil(() => app.viewStyle("id:fade-in-on-reveal-forced-text")?.effectiveOpacity === 1);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.wait(300);
    await app.screenshot(`units/fade-in-on-reveal/${os}.${scheme}.png`);
  });
}

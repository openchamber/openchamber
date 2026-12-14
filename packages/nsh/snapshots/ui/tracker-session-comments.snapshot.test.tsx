import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/tracker-session-comments/react.dark.layout.json";
import reactLight from "../../units/tracker-session-comments/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`tracker-session-comments fixture, ${scheme}`, async () => {
    const app = await openUnit("tracker-session-comments", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:tracker-session-comments-off-switch");
    await app.waitUntil(() => app.enabled("id:tracker-session-comments-off-switch") && app.count("id:tracker-session-comments-error-switch") === 0);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const [platformReport] = app.storage()[PROBE_KEY].split("\n", 1);
    const os = platformReport.slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/tracker-session-comments/${os}.${scheme}.png`);
  });
}

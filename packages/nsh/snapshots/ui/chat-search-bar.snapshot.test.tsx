import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/chat-search-bar/react.dark.layout.json";
import reactLight from "../../units/chat-search-bar/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`chat-search-bar fixture, ${scheme}`, async () => {
    const app = await openUnit("chat-search-bar", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:chat-search-bar-matches-status");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].split("\n")[0].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/chat-search-bar/${os}.${scheme}.png`);
  });
}

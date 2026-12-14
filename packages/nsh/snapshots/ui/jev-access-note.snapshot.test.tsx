import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/jev-access-note/react.dark.layout.json";
import reactLight from "../../units/jev-access-note/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`jev-access-note fixture, ${scheme}`, async () => {
    const app = await openUnit("jev-access-note", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:jev-access-note-inline");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/jev-access-note/${os}.${scheme}.png`);
  });
}

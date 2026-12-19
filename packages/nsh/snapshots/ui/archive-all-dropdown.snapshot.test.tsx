import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/archive-all-dropdown/react.dark.layout.json";
import reactLight from "../../units/archive-all-dropdown/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`archive-all-dropdown fixture, ${scheme}`, async () => {
    const app = await openUnit("archive-all-dropdown", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:archive-all-dropdown-narrow-confirm");
    expect(app.shows("id:archive-all-dropdown-rtl-tooltip")).toBe(false);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/archive-all-dropdown/${os}.${scheme}.png`);
  });
}

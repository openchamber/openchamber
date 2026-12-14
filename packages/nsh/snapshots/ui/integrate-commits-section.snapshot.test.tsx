import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { fixtureCommits } from "../../src/ui/integrate-commits-section.states";
import reactDark from "../../units/integrate-commits-section/react.dark.layout.json";
import reactLight from "../../units/integrate-commits-section/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`integrate-commits-section fixture, ${scheme}`, async () => {
    const app = await openUnit("integrate-commits-section", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitUntil(() => app.shows(`id:integrate-commits-section-expanded-commit-${fixtureCommits[0].sha}`));
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/integrate-commits-section/${os}.${scheme}.png`);
  });
}

import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/windows-window-controls/react.dark.layout.json";
import reactLight from "../../units/windows-window-controls/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  for (const [fixtureID, suffix] of [["windows-window-controls", ""], ["windows-window-controls-traffic", ".traffic"]] as const) {
    test(`${fixtureID} fixture, ${scheme}`, async () => {
      const app = await openUnit(fixtureID, { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
      await app.waitFor("id:fixture");
      const fixture = app.layout("id:fixture");
      expect(fixture).not.toBeNull();
      if (!fixture || headless(app)) return;
      await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
      const os = app.storage()[PROBE_KEY].slice("platform:".length);
      const reference = suffix ? fixture : react.root;
      await app.setViewport(Math.ceil(Math.max(fixture.width, reference.width)), Math.ceil(Math.max(fixture.height, reference.height)));
      await app.screenshot(`units/windows-window-controls/${os}${suffix}.${scheme}.png`);
    });
  }
}

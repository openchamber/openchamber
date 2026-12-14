import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { fontArtifactStates } from "../../src/ui/font-artifact.states";
import reactDark from "../../units/font-artifact/react.dark.layout.json";
import reactLight from "../../units/font-artifact/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`font-artifact fixture, ${scheme}`, async () => {
    const app = await openUnit("font-artifact", { platform: undefined, colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    for (const { id, source } of fontArtifactStates) {
      const part = source === "valid" ? "scroll" : source === "invalid" ? "failed" : "loading-label";
      await app.waitFor(`id:${id}-${part}`);
    }
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/font-artifact/${os}.${scheme}.png`);
  });
}

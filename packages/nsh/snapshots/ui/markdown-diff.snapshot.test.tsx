import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { markdownDiffStates } from "../../src/ui/markdown-diff.states";
import reactDark from "../../units/markdown-diff/react.dark.layout.json";
import reactLight from "../../units/markdown-diff/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`markdown-diff fixture, ${scheme}`, async () => {
    const app = await openUnit("markdown-diff", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    for (const { id, preview } of Object.values(markdownDiffStates)) {
      if (preview === "rich") await app.waitFor(`id:${id}-preview-entry-1`);
      if (preview === "invalid") await app.waitFor(`id:${id}-preview-fallback`);
    }
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/markdown-diff/${os}.${scheme}.png`);
  });
}

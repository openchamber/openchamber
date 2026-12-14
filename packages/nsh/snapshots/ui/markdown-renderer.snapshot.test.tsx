import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { markdownRendererReadyText } from "../../src/ui/markdown-renderer.states";
import reactDark from "../../units/markdown-renderer/react.dark.layout.json";
import reactLight from "../../units/markdown-renderer/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`markdown-renderer fixture, ${scheme}`, async () => {
    const app = await openUnit("markdown-renderer", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitUntil(() => app.shows(`text:${markdownRendererReadyText}`));
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/markdown-renderer/${os}.${scheme}.png`);
  });
}

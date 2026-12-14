import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/render-markdown-for-export/react.dark.layout.json";
import reactLight from "../../units/render-markdown-for-export/react.light.layout.json";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`render-markdown-for-export fixture, ${scheme}`, async () => {
    const app = await openUnit("render-markdown-for-export", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitUntil(() => app.count("id:render-markdown-for-export-rtl") === 1);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(
      Math.ceil(Math.max(fixture.width, reference.root.width)),
      Math.ceil(Math.max(fixture.height, reference.root.height)),
    );
    await app.screenshot(`units/render-markdown-for-export/${os}.${scheme}.png`);
  });
}

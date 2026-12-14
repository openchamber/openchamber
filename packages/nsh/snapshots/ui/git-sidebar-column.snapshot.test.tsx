import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/git-sidebar-column/react.dark.layout.json";
import reactLight from "../../units/git-sidebar-column/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`git-sidebar-column fixture, ${scheme}`, async () => {
    const app = await openUnit("git-sidebar-column", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitUntil(() => app.texts().includes("Fichiers modifiés"));
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/git-sidebar-column/${os}.${scheme}.png`);
  });
}

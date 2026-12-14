import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/new-worktree-dialog/react.dark.layout.json";
import reactLight from "../../units/new-worktree-dialog/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`new-worktree-dialog fixture, ${scheme}`, async () => {
    const app = await openUnit("new-worktree-dialog", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    await app.waitFor("id:new-worktree-dialog");
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(1280, fixture.width, react.root.width)), Math.ceil(Math.max(800, fixture.height, react.root.height)));
    await app.screenshot(`units/new-worktree-dialog/${os}.${scheme}.png`);
  });
}

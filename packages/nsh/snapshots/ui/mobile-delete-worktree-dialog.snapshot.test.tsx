import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { ENTER_DELAY_MS, ENTER_DURATION_MS } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";
import { mobileDeleteWorktreeDialogStates, mobileDeleteWorktreeDialogUnit as unit } from "../../src/ui/mobile-delete-worktree-dialog.states";
import reactDark from "../../units/mobile-delete-worktree-dialog/react.dark.layout.json";
import reactLight from "../../units/mobile-delete-worktree-dialog/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`mobile-delete-worktree-dialog fixture, ${scheme}`, async () => {
    const app = await openUnit(unit, { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.waitFor(`id:${mobileDeleteWorktreeDialogStates[0].id}`);
    await app.wait(ENTER_DELAY_MS + ENTER_DURATION_MS);
    await app.screenshot(`units/mobile-delete-worktree-dialog/${os}.${scheme}.png`);
  });
}

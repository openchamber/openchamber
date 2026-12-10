import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { TOOL_SCROLLABLE_SETTLE_MS, TOOL_SCROLLABLE_VIEWPORT } from "../../src/ui/tool-scrollable-section.states";
import { headless, openUnit, probeCount } from "../../tests/helpers/open-unit";

// The window keeps React's 1280×800: the vh max heights resolve against it, so it is not shrunk to the fixture.
for (const scheme of ["light", "dark"] as const) {
  test(`tool scrollable section fixture, ${scheme}`, async () => {
    const app = await openUnit(
      "tool-scrollable-section",
      { platform: "linux", colorScheme: scheme, ...TOOL_SCROLLABLE_VIEWPORT },
      { reportPlatform: "true" },
    );
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;

    await app.waitUntil(() => probeCount(app, "tss:done") === 1, { timeout: 10_000 });
    await app.wait(TOOL_SCROLLABLE_SETTLE_MS);
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    const os = (app.storage()[PROBE_KEY] ?? "").split("\n").find((call) => call.startsWith("platform:"))!.slice("platform:".length);
    await app.screenshot(`units/tool-scrollable-section/${os}.${scheme}.png`);
  });
}

import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/error-response-details/react.dark.layout.json";
import reactLight from "../../units/error-response-details/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`error response details fixture, ${scheme}`, async () => {
    const app = await openUnit(
      "error-response-details",
      { platform: "linux", colorScheme: scheme },
      { reportPlatform: "true" },
    );
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;

    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(
      Math.ceil(Math.max(fixture.width, reference.root.width)),
      Math.ceil(Math.max(fixture.height, reference.root.height)),
    );
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    await app.screenshot(`units/error-response-details/${os}.${scheme}.png`);
  });
}

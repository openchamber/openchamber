import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/lead-appearance/react.dark.layout.json";
import reactLight from "../../units/lead-appearance/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`lead-appearance fixture, ${scheme}`, async () => {
    const app = await openUnit("lead-appearance", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    const platform = () => app.storage()[PROBE_KEY]?.split("\n").find((call) => call.startsWith("platform:"));
    await app.waitUntil(() => platform() !== undefined);
    const os = platform()?.slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/lead-appearance/${os}.${scheme}.png`);
  });
}

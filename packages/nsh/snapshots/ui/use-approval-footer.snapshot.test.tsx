import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/use-approval-footer/react.dark.layout.json";
import reactLight from "../../units/use-approval-footer/react.light.layout.json";

for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`approval footer fixture, ${colorScheme}`, async () => {
    const app = await openUnit("use-approval-footer", { colorScheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/use-approval-footer/${os}.${colorScheme}.png`);
  });
}

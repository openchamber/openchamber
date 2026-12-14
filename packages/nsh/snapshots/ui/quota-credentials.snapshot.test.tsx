import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/quota-credentials/react.dark.layout.json";
import reactLight from "../../units/quota-credentials/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`quota-credentials fixture, ${scheme}`, async () => {
    const app = await openUnit("quota-credentials", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:quota-credentials-cursor-saved-delete");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/quota-credentials/${os}.${scheme}.png`);
  });
}

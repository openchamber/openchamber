import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/voice-api-key-field/react.dark.layout.json";
import reactLight from "../../units/voice-api-key-field/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`voice-api-key-field fixture, ${scheme}`, async () => {
    const app = await openUnit("voice-api-key-field", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:voice-api-key-field-rtl-input");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/voice-api-key-field/${os}.${scheme}.png`);
  });
}

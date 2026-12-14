import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/field-dictation-host/react.dark.layout.json";
import reactLight from "../../units/field-dictation-host/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`field-dictation-host fixture, ${scheme}`, async () => {
    const app = await openUnit("field-dictation-host", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    const reportedPlatform = () => app.storage()[PROBE_KEY]?.split("\n").find((call) => call.startsWith("platform:"));
    await app.waitUntil(() => reportedPlatform() !== undefined);
    const os = reportedPlatform()?.slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/field-dictation-host/${os}.${scheme}.png`);
  });
}

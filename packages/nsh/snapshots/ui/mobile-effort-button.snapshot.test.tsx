import { expect, open, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/mobile-effort-button/react.dark.layout.json";
import reactLight from "../../units/mobile-effort-button/react.light.layout.json";
import { headless } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`mobile-effort-button fixture, ${scheme}`, async () => {
    const app = await open("../../harness/Harness.tsx", {
      width: 1280,
      height: 800,
      colorScheme: scheme,
      host: { params: { unit: "mobile-effort-button", reportPlatform: "true" } },
    });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/mobile-effort-button/${os}.${scheme}.png`);
  });
}

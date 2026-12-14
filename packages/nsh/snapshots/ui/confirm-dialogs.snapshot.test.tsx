import { expect, open, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/confirm-dialogs/react.dark.layout.json";
import reactLight from "../../units/confirm-dialogs/react.light.layout.json";
import { headless } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`confirm-dialogs fixture, ${scheme}`, async () => {
    const app = await open("../../harness/Harness.tsx", {
      width: react.root.width,
      height: react.root.height,
      colorScheme: scheme,
      host: { params: { unit: "confirm-dialogs", reportPlatform: "true" } },
    });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.screenshot(`units/confirm-dialogs/${os}.${scheme}.png`);
  });
}

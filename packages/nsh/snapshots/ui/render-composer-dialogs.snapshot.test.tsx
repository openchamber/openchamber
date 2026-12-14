import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`render-composer-dialogs fixture, ${scheme}`, async () => {
    const app = await openUnit("render-composer-dialogs", { platform: "ios", colorScheme: scheme, width: 390, height: 840 }, { reportPlatform: "true" });
    await app.waitFor("id:render-composer-dialogs-attachment-camera");
    expect(app.layout("id:fixture")).not.toBeNull();
    if (headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.screenshot(`units/render-composer-dialogs/${os}.${scheme}.png`);
  });
}

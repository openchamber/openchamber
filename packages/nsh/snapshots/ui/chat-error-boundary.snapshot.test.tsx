import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`chat-error-boundary fixture, ${scheme}`, async () => {
    const app = await openUnit("chat-error-boundary", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    expect(app.layout("id:fixture")).not.toBeNull();
    if (headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const [platform] = app.storage()[PROBE_KEY].split("\n", 1);
    await app.screenshot(`units/chat-error-boundary/${platform.slice("platform:".length)}.${scheme}.png`);
  });
}

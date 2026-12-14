import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/chat-empty-state/react.dark.layout.json";
import reactLight from "../../units/chat-empty-state/react.light.layout.json";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`chat-empty-state fixture, ${scheme}`, async () => {
    const app = await openUnit("chat-empty-state", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitUntil(() => app.texts().includes("Démarrer une nouvelle discussion"));
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/chat-empty-state/${os}.${scheme}.png`);
  });
}

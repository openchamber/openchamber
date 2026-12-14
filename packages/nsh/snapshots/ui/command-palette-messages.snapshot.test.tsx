import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { commandPaletteMessagesStates, messageStateId } from "../../src/ui/command-palette-messages.states";
import reactDark from "../../units/command-palette-messages/react.dark.layout.json";
import reactLight from "../../units/command-palette-messages/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`command-palette-messages fixture, ${scheme}`, async () => {
    const app = await openUnit("command-palette-messages", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const frame = commandPaletteMessagesStates[0];
    await app.waitFor(`id:${messageStateId(frame, frame.rows[0])}`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/command-palette-messages/${os}.${scheme}.png`);
  });
}

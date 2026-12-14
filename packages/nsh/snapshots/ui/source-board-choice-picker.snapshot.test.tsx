import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { choicePickerID } from "../../src/ui/source-board-choice-picker.states";
import reactDark from "../../units/source-board-choice-picker/react.dark.layout.json";
import reactLight from "../../units/source-board-choice-picker/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`source-board-choice-picker fixture, ${scheme}`, async () => {
    const app = await openUnit("source-board-choice-picker", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor(`id:${choicePickerID("ready-row-build")}`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].split("\n")[0].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/source-board-choice-picker/${os}.${scheme}.png`);
  });
}

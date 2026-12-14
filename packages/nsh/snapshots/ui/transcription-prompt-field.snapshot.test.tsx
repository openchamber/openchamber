import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import rtlDark from "../../units/transcription-prompt-field-rtl/react.dark.layout.json";
import rtlLight from "../../units/transcription-prompt-field-rtl/react.light.layout.json";
import reactDark from "../../units/transcription-prompt-field/react.dark.layout.json";
import reactLight from "../../units/transcription-prompt-field/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

const fixtures = [
  ["transcription-prompt-field", "light", reactLight],
  ["transcription-prompt-field", "dark", reactDark],
  ["transcription-prompt-field-rtl", "light", rtlLight],
  ["transcription-prompt-field-rtl", "dark", rtlDark],
] as const;

for (const [unit, scheme, react] of fixtures) {
  test(`${unit} fixture, ${scheme}`, async () => {
    const app = await openUnit(unit, { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor(`id:${unit === "transcription-prompt-field" ? `${unit}-base` : unit}-field`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/${unit}/${os}.${scheme}.png`);
  });
}

import { expect, open, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { newPinListDialogState } from "../../src/ui/new-pin-list-dialog.states";
import reactDark from "../../units/new-pin-list-dialog/react.dark.layout.json";
import reactLight from "../../units/new-pin-list-dialog/react.light.layout.json";
import { headless } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`new-pin-list-dialog fixture, ${scheme}`, async () => {
    const { width, height } = newPinListDialogState("new-pin-list-dialog-empty");
    const app = await open("../../harness/Harness.tsx", {
      width, height, colorScheme: scheme,
      host: { params: { unit: "new-pin-list-dialog", reportPlatform: "true" } },
    });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/new-pin-list-dialog/${os}.${scheme}.png`);
  });
}

import os from "os";
import { expect, open, test } from "nsh/test";

import reactDark from "../../units/check-run-list/react.dark.layout.json";
import reactLight from "../../units/check-run-list/react.light.layout.json";
import { headless } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`check-run-list fixture, ${scheme}`, async () => {
    const app = await open("../../harness/Harness.tsx", { width: 1280, height: 800, colorScheme: scheme, host: { params: { unit: "check-run-list" } } });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    const platform = os.platform() === "darwin" ? "macos" : os.platform();
    await app.screenshot(`units/check-run-list/${platform}.${scheme}.png`);
  });
}

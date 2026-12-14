import os from "os";
import { expect, test } from "nsh/test";

import reactDark from "../../units/branch-comparison-selector/react.dark.layout.json";
import reactLight from "../../units/branch-comparison-selector/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`branch-comparison-selector fixture, ${scheme}`, async () => {
    const app = await openUnit("branch-comparison-selector", { colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitFor("text:الفرع الأساسي");
    const hostPlatform = os.platform();
    const platform = hostPlatform === "darwin" ? "macos" : hostPlatform;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/branch-comparison-selector/${platform}.${scheme}.png`);
  });
}

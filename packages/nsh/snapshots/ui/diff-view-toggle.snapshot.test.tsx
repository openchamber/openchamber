import os from "os";
import { expect, test } from "nsh/test";

import reactDark from "../../units/diff-view-toggle/react.dark.layout.json";
import reactLight from "../../units/diff-view-toggle/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`diff-view-toggle fixture, ${scheme}`, async () => {
    const app = await openUnit("diff-view-toggle", { colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/diff-view-toggle/${os.platform()}.${scheme}.png`);
  });
}

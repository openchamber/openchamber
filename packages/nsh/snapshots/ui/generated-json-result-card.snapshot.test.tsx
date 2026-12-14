import os from "os";
import { expect, test } from "nsh/test";

import reactDark from "../../units/generated-json-result-card/react.dark.layout.json";
import reactLight from "../../units/generated-json-result-card/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`generated-json-result-card fixture, ${scheme}`, async () => {
    const app = await openUnit("generated-json-result-card", { platform: "linux", colorScheme: scheme });
    await app.waitFor("id:generated-json-result-card-commit");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/generated-json-result-card/${os.platform()}.${scheme}.png`);
  });
}

import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/use-code-selection-comment/react.dark.layout.json";
import reactLight from "../../units/use-code-selection-comment/react.light.layout.json";

const unit = "use-code-selection-comment";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`${unit} fixture, ${scheme}`, async () => {
    const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/${unit}/linux.${scheme}.png`);
  });
}

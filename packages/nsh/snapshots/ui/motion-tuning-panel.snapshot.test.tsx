import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/motion-tuning-panel/react.dark.layout.json";
import reactLight from "../../units/motion-tuning-panel/react.light.layout.json";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`motion tuning panel, ${scheme}`, async () => {
    const app = await openUnit("motion-tuning-panel", { colorScheme: scheme });
    await app.waitUntil(() => app.texts().includes("Українська"));
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, reference.root.width)), Math.ceil(Math.max(fixture.height, reference.root.height)));
    await app.screenshot(`units/motion-tuning-panel/macos.${scheme}.png`);
  });
}

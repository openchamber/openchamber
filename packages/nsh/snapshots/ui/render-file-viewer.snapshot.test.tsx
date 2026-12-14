import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  test(`render-file-viewer fixture, ${colorScheme}`, async () => {
    const app = await openUnit("render-file-viewer", { colorScheme });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    await app.screenshot(`units/render-file-viewer/macos.${colorScheme}.png`);
  });
}

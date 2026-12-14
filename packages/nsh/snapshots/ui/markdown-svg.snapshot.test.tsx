import { expect, test } from "nsh/test";

import { markdownSvgStates } from "../../src/ui/markdown-svg.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  test(`markdown-svg fixture, ${colorScheme}`, async () => {
    const app = await openUnit("markdown-svg", { colorScheme });
    expect(app.layout("id:markdown-svg-base-img")).not.toBeNull();
    if (headless(app)) return;

    for (const { id, outcome } of markdownSvgStates) {
      if (outcome === "failed") await app.waitFor(`id:${id}-failed`);
    }
    const fixture = app.layout("id:fixture")!;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    await app.screenshot(`units/markdown-svg/macos.${colorScheme}.png`);
  });
}

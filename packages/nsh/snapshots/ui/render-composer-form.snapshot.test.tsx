import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  test(`composer form, ${colorScheme}`, async () => {
    const app = await openUnit("render-composer-form", { platform: "linux", colorScheme });
    expect(app.layout("id:composer-form-surface")).not.toBeNull();
    if (!headless(app)) await app.screenshot(`units/render-composer-form/linux.${colorScheme}.png`);
  });
}

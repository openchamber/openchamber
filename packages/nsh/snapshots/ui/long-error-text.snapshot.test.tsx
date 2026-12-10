import os from "os";
import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";
import light from "../../units/long-error-text/react.light.layout.json";

for (const scheme of ["light", "dark"] as const) {
  test(`long-error-text fixture, ${scheme}`, async () => {
    const app = await openUnit("long-error-text", {
      colorScheme: scheme, width: light.root.width, height: light.root.height,
    });
    expect(app.layout("id:fixture")?.width).toBe(light.root.width);
    if (headless(app)) return;
    await app.screenshot(`units/long-error-text/${os.platform()}.${scheme}.png`);
  });
}

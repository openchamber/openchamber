import os from "os";
import { expect, open, test } from "nsh/test";

import { headless } from "../../tests/helpers/open-unit";

const unit = "mcp-runtime-status-badge";

for (const scheme of ["light", "dark"] as const) {
  test(`${unit} fixture, ${scheme}`, async () => {
    const app = await open("../../harness/Harness.tsx", { width: 1280, height: 800, colorScheme: scheme, host: { params: { unit } } });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBe(null);
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    await app.screenshot(`units/${unit}/${os.platform()}.${scheme}.png`);
  });
}

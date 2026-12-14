import os from "os";
import { expect, test } from "nsh/test";

import reactDark from "../../units/shared-trust-confirm-dialog/react.dark.layout.json";
import reactLight from "../../units/shared-trust-confirm-dialog/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`shared-trust-confirm-dialog fixture, ${scheme}`, async () => {
    const app = await openUnit("shared-trust-confirm-dialog", {
      colorScheme: scheme,
      width: Math.ceil(react.root.width),
      height: Math.ceil(react.root.height),
    });
    await app.waitFor("id:shared-trust-confirm-dialog-base");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.screenshot(`units/shared-trust-confirm-dialog/${os.platform()}.${scheme}.png`);
  });
}

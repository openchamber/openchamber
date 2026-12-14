import { test } from "nsh/test";

import { mobileUpdateID } from "../../src/ui/mobile-app-update-toast.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`mobile app update toast, ${scheme}`, async () => {
    const app = await openUnit("mobile-app-update-toast", { colorScheme: scheme });
    await app.waitFor(`id:${mobileUpdateID("base-action")}`);
    if (!headless(app)) await app.screenshot(`units/mobile-app-update-toast/macos.${scheme}.png`);
  });
}

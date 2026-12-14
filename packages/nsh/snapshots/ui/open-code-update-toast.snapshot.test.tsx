import { expect, test } from "nsh/test";

import { OPEN_CODE_UPDATE_UNIT, openCodeUpdateToastStates } from "../../src/ui/open-code-update-toast.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`open-code-update-toast fixture, ${scheme}`, async () => {
    const app = await openUnit(OPEN_CODE_UPDATE_UNIT, { colorScheme: scheme });
    const offer = `id:${openCodeUpdateToastStates[0].id}-offer`;
    await app.waitFor(offer);
    expect(app.count(offer)).toBe(1);
    if (!headless(app)) await app.screenshot(`units/open-code-update-toast/macos.${scheme}.png`);
  });
}

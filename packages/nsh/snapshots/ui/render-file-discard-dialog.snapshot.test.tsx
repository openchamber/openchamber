import { expect, test } from "nsh/test";

import { fileDiscardUnit, renderFileDiscardDialogStates } from "../../src/ui/render-file-discard-dialog.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  test(`file discard dialog, ${colorScheme}`, async () => {
    const { id, width, height } = renderFileDiscardDialogStates[0];
    const app = await openUnit(fileDiscardUnit, { width, height, colorScheme }, { state: id });
    await app.waitFor(`id:${id}`);
    expect(app.layout(`id:${id}`)?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/${fileDiscardUnit}/macos.${colorScheme}.png`);
  });
}

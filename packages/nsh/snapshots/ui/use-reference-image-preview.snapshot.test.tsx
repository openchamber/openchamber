import { expect, test } from "nsh/test";

import { referencePreviewImageId, referencePreviewUnit } from "../../src/ui/use-reference-image-preview.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  test(`${referencePreviewUnit} gallery, ${colorScheme}`, async () => {
    const app = await openUnit(referencePreviewUnit, { colorScheme }, { state: "gallery" });
    await app.waitFor(`id:${referencePreviewImageId("viewer-ready")}`);
    await app.waitFor("text:After");
    expect(app.layout("id:fixture")).not.toBeNull();
    if (!headless(app)) await app.screenshot(`units/${referencePreviewUnit}/macos.${colorScheme}.png`);
  });
}

import os from "os";
import { expect, test } from "nsh/test";

import reactDark from "../../units/tool-part-diff-preview/react.dark.layout.json";
import reactLight from "../../units/tool-part-diff-preview/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`tool part diff preview, ${scheme}`, async () => {
    const app = await openUnit("tool-part-diff-preview", {
      width: reference.root.width,
      height: reference.root.height,
      colorScheme: scheme,
    });
    expect(app.shows("id:tool-part-diff-preview-unified-renderer")).toBe(true);
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (headless(app)) return;
    await app.screenshot(`units/tool-part-diff-preview/${os.platform()}.${scheme}.png`);
  });
}

import os from "os";
import { expect, test } from "nsh/test";

import reactDark from "../../units/plain-diff-fallback/react.dark.layout.json";
import reactLight from "../../units/plain-diff-fallback/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`plain diff fallback fixture, ${scheme}`, async () => {
    const app = await openUnit("plain-diff-fallback", {
      width: reference.root.width,
      height: reference.root.height,
      colorScheme: scheme,
    });
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (headless(app)) return;

    await app.screenshot(`units/plain-diff-fallback/${os.platform()}.${scheme}.png`);
    for (const node of reference.nodes.filter(({ textBounds }) => textBounds === null)) {
      const actual = app.layout(`id:${node.testID}`);
      expect({ id: node.testID, height: actual?.height }).toEqual({ id: node.testID, height: node.bounds.height });
    }
  });
}

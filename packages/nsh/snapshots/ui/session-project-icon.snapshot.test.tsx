import { platform } from "os";
import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/session-project-icon/react.dark.layout.json";
import reactLight from "../../units/session-project-icon/react.light.layout.json";

const unit = "session-project-icon";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`session project icons with settled images, ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    const { width, height } = reference.root;
    await app.setViewport(width, height);
    const root = app.layout("id:fixture")!;
    expect([root.width, root.height, root.clipped]).toEqual([width, height, false]);
    if (headless(app)) return;
    await app.waitUntil(() => app.viewStyle(`id:${unit}-image-folder`)?.opacity === 0);
    await app.waitUntil(() => app.count(`id:${unit}-failed-photo`) === 0);
    expect(app.viewStyle(`id:${unit}-failed-camera`)?.effectiveOpacity).toBe(1);
    await app.screenshot(`units/${unit}/${platform()}.${scheme}.png`);
  });
}

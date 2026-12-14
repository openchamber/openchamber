import { platform } from "os";
import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/page-ask-status/react.waiting-dim.dark.layout.json";
import reactLight from "../../units/page-ask-status/react.waiting-dim.light.layout.json";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`page-ask-status window in ${scheme}`, async () => {
    const { width, height } = reference.root;
    const app = await openUnit("page-ask-status", { width, height, colorScheme: scheme, clock: {} });
    const fixture = app.layout("id:fixture");
    expect([fixture?.width, fixture?.height, fixture?.clipped]).toEqual([width, height, false]);
    if (headless(app)) return;

    const dot = reference.nodes.find(node => node.testID === "page-ask-waiting-dot")!;
    await app.waitUntil(() => Math.abs((app.viewStyle(`id:${dot.testID}`)?.opacity ?? NaN) - dot.opacity) < 0.000001);
    for (const state of ["", ".waiting-dim"]) {
      await app.screenshot(`units/page-ask-status/${platform()}${state}.${scheme}.png`);
    }
  });
}

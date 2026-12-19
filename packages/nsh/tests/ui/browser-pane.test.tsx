import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/browser-pane/react.dark.layout.json";
import reactLight from "../../units/browser-pane/react.light.layout.json";
import { BROWSER_PANE_ID } from "../../src/ui/browser-pane.states";
import { openUnit } from "../helpers/open-unit";

describe("BrowserPane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the pane has React's size, ${scheme}`, async () => {
      const app = await openUnit("browser-pane", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${BROWSER_PANE_ID}-frame`);
      if (!expected) return;
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${BROWSER_PANE_ID}-frame`)?.height }, { id: expected?.testID, height: expected.bounds.height });
    });
  }

  test("an empty tab shows no loading bar, failure or wait", async () => {
    const app = await openUnit("browser-pane");
    expect(app.count(`id:${BROWSER_PANE_ID}-progress`)).toBe(0);
    expect(app.count(`id:${BROWSER_PANE_ID}-failed`)).toBe(0);
    expect(app.count(`id:${BROWSER_PANE_ID}-waiting`)).toBe(0);
    expect(app.shows(`id:${BROWSER_PANE_ID}-stage`)).toBe(true);
  });
});

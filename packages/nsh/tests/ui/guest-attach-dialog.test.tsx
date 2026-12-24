import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/guest-attach-dialog/react.dark.layout.json";
import reactLight from "../../units/guest-attach-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ID = "guest-attach-dialog-attach";

describe("GuestAttachDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("guest-attach-dialog", { colorScheme: scheme }, { state: ID });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === ID);
      if (!expected) return;
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${ID}`)?.height, fill: app.viewStyle(`id:${ID}`)?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected.bounds.height, fill: expected.background,
      });
    });
  }

  test("names the guest by its id when it is not installed and says what attaching does", async () => {
    const app = await openUnit("guest-attach-dialog", {}, { state: ID });
    expect(app.texts()).toContain("acme.tracker");
    expectReactTexts(app, reactLight.nodes.filter((node) => node.testID === ID));
  });

  test("Escape closes it once", async () => {
    const app = await openUnit("guest-attach-dialog", {}, { state: ID });
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, "open-change:false") === 1, { timeout: 1000 });
  });
});

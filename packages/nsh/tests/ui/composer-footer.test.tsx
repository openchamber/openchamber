import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { composerFooterStates } from "../../src/ui/composer-footer.states";
import reactDark from "../../units/composer-footer/react.dark.layout.json";
import reactLight from "../../units/composer-footer/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...composerFooterStates];

describe("ComposerFooter", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("composer-footer", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("composer-footer");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("while OpenCode starts, the footer says so", async () => {
    const app = await openUnit("composer-footer");
    expect(app.shows("id:composer-footer-waiting-waiting")).toBe(true);
    expect(app.texts()).toContain(t("chat.chatInput.waitingForOpenCode"));
    expect(app.count("id:composer-footer-desktop-waiting")).toBe(0);
  });

  test("the phone footer is 48 points high", async () => {
    const app = await openUnit("composer-footer");
    expect(app.layout("id:composer-footer-mobile")?.height).toBe(48);
  });
});

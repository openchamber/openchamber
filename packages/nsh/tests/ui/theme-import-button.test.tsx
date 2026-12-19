import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { themeImportButtonStates } from "../../src/ui/theme-import-button.states";
import reactDark from "../../units/theme-import-button/react.dark.layout.json";
import reactLight from "../../units/theme-import-button/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...themeImportButtonStates];
const ids = [...states.map(({ id }) => id), ...states.map(({ id }) => `${id}-button`)];

describe("ThemeImportButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("theme-import-button", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("theme-import-button");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the button names its action, shows the label only when the page is wide, and says when it is busy", async () => {
    const app = await openUnit("theme-import-button");
    expect(app.accessibility("id:theme-import-button-base-button")?.name).toBe("Browse themes");
    expect(app.shows("id:theme-import-button-base-button >> text:Browse themes")).toBe(false);
    expect(app.shows("id:theme-import-button-wide-button >> text:Browse themes")).toBe(true);
    const busy = app.accessibility("id:theme-import-button-busy-button");
    expect(busy?.disabled).toBe(true);
  });
});

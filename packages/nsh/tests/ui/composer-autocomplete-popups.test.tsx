import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { composerAutocompletePopupsStates } from "../../src/ui/composer-autocomplete-popups.states";
import reactDark from "../../units/composer-autocomplete-popups/react.dark.layout.json";
import reactLight from "../../units/composer-autocomplete-popups/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit } from "../helpers/open-unit";

const UNIT = "composer-autocomplete-popups";
const states = [...composerAutocompletePopupsStates];

describe("ComposerAutocompletePopups", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.wait(400);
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
      expectHeightsAndFills(app, react);
    });
  }

  test("nothing is drawn while no autocomplete is open", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:composer-popups-closed")).toBe(0);
    expect(app.count("id:composer-popups-command")).toBe(1);
  });

  test("an open mention popup is the file mention list", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:composer-popups-mention-mention")).toBe(1);
    expect(app.count("id:composer-popups-emoji-mention")).toBe(0);
  });

  test("a caret position places the popup at the caret, above it when asked", async () => {
    const app = await openUnit(UNIT);
    await app.wait(400);
    const above = app.layout("id:composer-popups-caret-above-mention");
    expect(above?.width).toBe(360);
    expect(above?.x).toBe(40);
  });
});

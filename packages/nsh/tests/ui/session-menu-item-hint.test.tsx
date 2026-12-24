import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";

import { sessionMenuItemHintStates } from "../../src/ui/session-menu-item-hint.states";
import reactDark from "../../units/session-menu-item-hint/react.dark.layout.json";
import reactLight from "../../units/session-menu-item-hint/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const states = [...sessionMenuItemHintStates];

describe("SessionMenuItemHint", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-menu-item-hint", { colorScheme: scheme });
      for (const { id, props } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        // Only the text wraps here, and without fonts the test host can wrap it into more lines than React.
        const long = id === "session-menu-item-hint-children-long";
        const text = app.layout(`id:${id} >> text:${props.children}`)?.height;
        const height = app.layout(`id:${id}`)?.height;
        expectReactBox({ id, height: long ? heightAroundTexts(height, [{ height: text, line: 24 }]) + 48 : height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-menu-item-hint");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a held finger opens no hint, as React's controlled tooltip does not", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "ios", clock: {}, host: { params: { unit: "session-menu-item-hint" } } });
    const { id, props } = states[0];
    await app.dragAndHold(`id:${id}`, { x: 0 }, { hold: 650 });
    expect(app.texts()).not.toContain(props.hint);
    await app.drop();
  });
});

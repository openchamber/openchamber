import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { chatQuoteBodyStates } from "../../src/ui/chat-quote-body.states";
import reactDark from "../../units/chat-quote-body/react.dark.layout.json";
import reactLight from "../../units/chat-quote-body/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("ChatQuoteBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("chat-quote-body", { colorScheme: scheme });
      for (const { id } of chatQuoteBodyStates) {
        const expected = react.nodes.find((node) => node.testID === id);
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
    const app = await openUnit("chat-quote-body");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});

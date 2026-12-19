import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { waitingReceivedPagesBadgeStates } from "../../src/ui/waiting-received-pages-badge.states";
import reactDark from "../../units/waiting-received-pages-badge/react.dark.layout.json";
import reactLight from "../../units/waiting-received-pages-badge/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("WaitingReceivedPagesBadge", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("waiting-received-pages-badge", { colorScheme: scheme });
      for (const { id } of waitingReceivedPagesBadgeStates) {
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
    const app = await openUnit("waiting-received-pages-badge");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});

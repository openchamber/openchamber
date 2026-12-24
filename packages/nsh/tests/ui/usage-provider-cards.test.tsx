import { expectReactBox } from "../helpers/react-box";
import { expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { usageProviderCardsStates, usageProviderRowIds } from "../../src/ui/usage-provider-cards.states";
import reactDark from "../../units/usage-provider-cards/react.dark.layout.json";
import reactLight from "../../units/usage-provider-cards/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

// React keeps the plan as the provider sent it and CSS capitalizes it; NSH lists what is drawn.
const PLAN = { written: "max", drawn: "Max" };

const ids = usageProviderCardsStates.flatMap((state) => [state.id, ...usageProviderRowIds(state)]);

describe("UsageProviderCards", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("usage-provider-cards", { colorScheme: scheme });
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
    const app = await openUnit("usage-provider-cards");
    const nodes = reactLight.nodes.map((node: { testID: string | null; text?: string | null }) => ({
      testID: node.testID,
      text: node.text?.replace(PLAN.written, PLAN.drawn),
    }));
    expect(nodes.filter(({ text }: { text?: string }) => text?.includes(PLAN.drawn)).length).toBe(usageProviderCardsStates.length);
    expectReactTexts(app, nodes);
  });

  test("a card shows its plan, account, rows with resets and values, or its status alone", async () => {
    const app = await openUnit("usage-provider-cards");
    const texts = app.texts();
    for (const text of ["Claude", "Max", "bo@example.com", "5h", "in 2h 10m", "42%", "Opus · Week", "86%", "Updated a while ago", "Nothing reported"]) {
      expect(texts).toContain(text);
    }
    expect(app.count("id:usage-provider-cards-usage-row-openrouter-weekly")).toBe(0);
  });
});

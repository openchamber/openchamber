import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionBulkActionsStates } from "../../src/ui/session-bulk-actions.states";
import reactDark from "../../units/session-bulk-actions/react.dark.layout.json";
import reactLight from "../../units/session-bulk-actions/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...sessionBulkActionsStates];

describe("SessionBulkActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-bulk-actions", { colorScheme: scheme });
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
    const app = await openUnit("session-bulk-actions");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("with selection mode on, the bulk action bar is shown", async () => {
    const app = await openUnit("session-bulk-actions");
    const base = app.layout("id:session-bulk-actions-base");
    expect(base !== null && base.height > 0).toBe(true);
  });
});

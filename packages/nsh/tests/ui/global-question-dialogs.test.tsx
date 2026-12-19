import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { globalQuestionDialogsStates } from "../../src/ui/global-question-dialogs.states";
import reactDark from "../../units/global-question-dialogs/react.dark.layout.json";
import reactLight from "../../units/global-question-dialogs/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("GlobalQuestionDialogs", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("global-question-dialogs", { colorScheme: scheme });
      for (const { id } of globalQuestionDialogsStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, found: !!expected }).toEqual({ id, found: true });
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("without a question there is no dialog or text", async () => {
    const app = await openUnit("global-question-dialogs");
    expect(app.count("role:dialog")).toBe(0);
    expect(app.texts()).toEqual([]);
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { workflowAgentPlaceStates } from "../../src/ui/workflow-agent-place.states";
import reactDark from "../../units/workflow-agent-place/react.dark.layout.json";
import reactLight from "../../units/workflow-agent-place/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("WorkflowAgentPlace", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("workflow-agent-place", { colorScheme: scheme });
      for (const { id } of workflowAgentPlaceStates) {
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
    const app = await openUnit("workflow-agent-place");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});

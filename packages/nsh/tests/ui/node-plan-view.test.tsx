import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { nodePlanViewStates } from "../../src/ui/node-plan-view.states";
import reactDark from "../../units/node-plan-view/react.dark.layout.json";
import reactLight from "../../units/node-plan-view/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

function referenceNode(nodes: readonly ReferenceNode[], id: string) {
  const node = nodes.find((row) => row.testID === id);
  if (!node) throw new Error(`React did not render ${id}`);
  return node;
}

describe("NodePlanView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`fills each plan viewport and preserves React's raw text in ${scheme}`, async () => {
      const app = await openUnit("node-plan-view", { colorScheme: scheme });
      const texts = app.texts();

      for (const { id, height, props } of nodePlanViewStates) {
        const viewport = referenceNode(react.nodes, id);
        const pre = referenceNode(react.nodes, `${id}-content`);
        for (const node of [referenceNode(react.nodes, `${id}-frame`), viewport, pre]) {
          expect(app.count(`id:${node.testID}`)).toBe(1);
          expectReactBox({ id: node.testID, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
            id: node.testID, fill: node.background,
          });
        }

        expect(viewport.bounds.height).toBe(height);
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: viewport.bounds.height });
        if (id !== "node-plan-view-narrow") {
          expectReactBox({ id: pre?.testID, height: app.layout(`id:${id}-content`)?.height }, { id: pre?.testID, height: pre.bounds.height });
        } else {
          expect(app.layout(`id:${id}-content`)?.height).toBeGreaterThan(32 + 2 * 21);
        }

        const raw = props.plan.raw;
        const expected = raw === null ? "Impossible de charger ce plan" : raw;
        expect(pre.text).toBe(expected || null);
        if (expected) expect(texts.filter((text) => text === expected)).toHaveLength(1);
      }
    });
  }

  test("scrolls an overflowing plan without moving its viewport", async () => {
    const app = await openUnit("node-plan-view");
    const viewport = "id:node-plan-view-overflow";
    const content = "id:node-plan-view-overflow-content";
    const frame = app.layout(viewport);
    const start = app.layout(content);
    if (!frame || !start) throw new Error("Missing overflowing plan");
    expect(start.height).toBeGreaterThan(frame.height);

    await app.scroll(viewport, 60);
    expect(app.layout(content)?.y).toBe(start.y - 60);
    expect(app.layout(viewport)).toEqual(frame);

    await app.scroll(viewport, -60);
    expect(app.layout(content)?.y).toBe(start.y);
  });
});

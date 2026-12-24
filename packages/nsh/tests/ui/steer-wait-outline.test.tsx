import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { steerWaitOutlineStates } from "../../src/ui/steer-wait-outline.states";
import reactDark from "../../units/steer-wait-outline/react.dark.layout.json";
import reactLight from "../../units/steer-wait-outline/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit } from "../helpers/open-unit";

describe("SteerWaitOutline", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("steer-wait-outline", { colorScheme: scheme });
      for (const { id, collapsed } of steerWaitOutlineStates) {
        const stroke = `${id}-stroke`;
        const targets = collapsed ? [`${id}-frame`, id] : [`${id}-frame`, id, stroke];
        for (const target of targets) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === target);
          const selector = `id:${target}`;
          if (!expected) throw new Error(`Missing React layout for ${target}`);
          if (isEmptyInBoth(app, target, expected)) continue;
          expect(app.count(selector)).toBe(1);
          expectReactBox({ id: expected?.testID, target, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: expected?.testID, target, height: expected.bounds.height, fill: expected.background,
          });
        }
        if (collapsed) {
          expect(react.nodes.some((node: { testID: string | null }) => node.testID === stroke)).toBe(false);
          expect(app.count(`id:${stroke}`)).toBe(0);
        }
      }
    });
  }

  test("keeps the outline out of the accessibility tree", async () => {
    const app = await openUnit("steer-wait-outline");
    for (const { id, collapsed } of steerWaitOutlineStates) {
      expect(app.accessibility(`id:${id}`)).toBeNull();
      if (!collapsed) expect(app.accessibility(`id:${id}-stroke`)).toBeNull();
    }
  });

  test("preserves React's long and translated fixture texts", async () => {
    const app = await openUnit("steer-wait-outline");
    for (const { id, message, translation } of steerWaitOutlineStates) {
      if (!message && !translation) continue;
      const expected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${id}-message`);
      if (!expected?.text) throw new Error(`Missing React text for ${id}`);
      expect(app.texts()).toContain(expected.text);
    }
  });
});

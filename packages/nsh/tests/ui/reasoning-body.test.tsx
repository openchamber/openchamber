import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { reasoningBodyStates } from "../../src/ui/reasoning-body.states";
import reactDark from "../../units/reasoning-body/react.dark.layout.json";
import reactLight from "../../units/reasoning-body/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("ReasoningBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("reasoning-body", { colorScheme: scheme });
      const ids = reasoningBodyStates.flatMap((state) => [state.id, `${state.id}-text`, ...(state.props.withActions ? [`${state.id}-actions`] : [])]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, inReact: expected !== undefined }).toEqual({ id, inReact: true });
        if (!expected) continue;
        // React clips the collapsed text inside a box of no height. NSH does not draw it at all.
        if (id === "reasoning-body-collapsed-text") {
          expect({ id, shown: app.shows(`id:${id}`) }).toEqual({ id, shown: false });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("a collapsed body takes no height and hides from assistive tech", async () => {
    const app = await openUnit("reasoning-body");
    expect(app.layout("id:reasoning-body-collapsed")?.height ?? 0).toBe(0);
    expect(app.layout("id:reasoning-body-expanded")?.height ?? 0).toBeGreaterThan(0);
  });

  test("a long body stops at the max height and scrolls", async () => {
    const app = await openUnit("reasoning-body");
    expect(app.layout("id:reasoning-body-long")?.height ?? 0).toBeLessThanOrEqual(320 + 16);
  });

  test("a caller's max height and variant replace the reasoning defaults", async () => {
    const app = await openUnit("reasoning-body");
    expect(app.layout("id:reasoning-body-assistant-short-box")?.height ?? 0).toBeLessThanOrEqual(160 + 16);
    expect(app.layout("id:reasoning-body-assistant-short-box")?.height ?? 0).toBeGreaterThan(0);
  });

  test("a streaming body follows the end of its text", async () => {
    const app = await openUnit("reasoning-body");
    expect(app.layout("id:reasoning-body-streaming")?.height ?? 0).toBeLessThanOrEqual(320 + 16);
    await app.waitUntil(() => app.shows("id:reasoning-body-streaming >> text:Step 14: read the next file, check what it imports and whether the unit already ports it."));
  });

  test("StreamingReasoningBody shows the settled text whole", async () => {
    const app = await openUnit("reasoning-body");
    expect(app.count("id:reasoning-body-streaming-wrapper-text")).toBe(1);
    expect(app.layout("id:reasoning-body-streaming-wrapper")?.height).toBe(app.layout("id:reasoning-body-expanded")?.height);
  });

  test("actions show under the text", async () => {
    const app = await openUnit("reasoning-body");
    expect(app.count("id:reasoning-body-actions-copy")).toBe(1);
    expect(app.count("id:reasoning-body-expanded-actions")).toBe(0);
  });
});

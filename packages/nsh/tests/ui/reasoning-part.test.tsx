import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { reasoningPartStates } from "../../src/ui/reasoning-part.states";
import reactDark from "../../units/reasoning-part/react.dark.layout.json";
import reactLight from "../../units/reasoning-part/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...reasoningPartStates];

describe("ReasoningPart", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("reasoning-part", { colorScheme: scheme });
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

  test("a finished trace is collapsed with its summary and a button to expand it", async () => {
    const app = await openUnit("reasoning-part");
    const toggle = app.accessibility("id:reasoning-part-done-block-toggle");
    expect({ role: toggle?.role, name: toggle?.name, expanded: toggle?.expanded }).toEqual({ role: "button", name: "Expand reasoning trace", expanded: false });
    expect(app.shows("id:reasoning-part-done-block-summary")).toBe(true);
  });

  test("pressing the row expands it once and names it for collapsing", async () => {
    const app = await openUnit("reasoning-part");
    await app.press("id:reasoning-part-done-block-toggle");
    await app.waitUntil(() => app.accessibility("id:reasoning-part-done-block-toggle")?.name === "Collapse reasoning trace");
    expect(probeCount(app, "expand:part-reasoning-part-done")).toBe(1);
    expect(app.count("id:reasoning-part-done-block-summary")).toBe(0);
  });

  test("a streaming trace says it is thinking and stays collapsed until pressed; cached reasoning without an end is not streaming", async () => {
    const app = await openUnit("reasoning-part");
    const streaming = "id:reasoning-part-streaming-block-toggle";
    expect(app.accessibility(streaming)?.expanded).toBe(false);
    expect(app.texts()).toContain("Thinking");
    await app.press(streaming);
    expect(app.accessibility(streaming)?.expanded).toBe(true);
    expect(app.accessibility("id:reasoning-part-cached-block-toggle")?.expanded).toBe(false);
  });

  test("whitespace-only reasoning draws nothing", async () => {
    const app = await openUnit("reasoning-part");
    expect(app.count("id:reasoning-part-empty-block")).toBe(0);
  });
});

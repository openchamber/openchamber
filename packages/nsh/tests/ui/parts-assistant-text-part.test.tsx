import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { assistantTextPartStates } from "../../src/ui/parts-assistant-text-part.states";
import reactDark from "../../units/parts-assistant-text-part/react.dark.layout.json";
import reactLight from "../../units/parts-assistant-text-part/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";

const states = [...assistantTextPartStates];

describe("AssistantTextPart", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("parts-assistant-text-part", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(states.length / 2);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("parts-assistant-text-part");
    // React's captions are capitals by style only.
    const texts = app.texts().filter((text) => text !== "•").map((text) => text.toLowerCase());
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text.replaceAll("\n", "").toLowerCase());
  });

  test("invisible text draws nothing", async () => {
    const app = await openUnit("parts-assistant-text-part");
    expect(app.count("id:parts-assistant-text-part-invisible")).toBe(0);
  });

  test("a finished reply that is a generated commit message is drawn as its card, not as markdown", async () => {
    const app = await openUnit("parts-assistant-text-part");
    expect(app.texts()).toContain("fix(build): align zod versions");
    expect(app.count("id:parts-assistant-text-part-commit >> text:Generated commit message")).toBe(1);
  });

  test("while streaming, only the committed blocks show, in a text part and in reasoning during cooldown", async () => {
    const app = await openUnit("parts-assistant-text-part");
    const texts = app.texts();
    expect(texts).toContain("The first block is fully written and committed.");
    expect(app.count("id:parts-assistant-text-part-streaming >> text:The second block is still being written")).toBe(0);
    expect(app.count("id:parts-assistant-text-part-sealed >> text:The second block is still being written")).toBe(1);
    expect(app.count("id:parts-assistant-text-part-streaming")).toBe(1);
    expect(app.count("id:parts-assistant-text-part-cooldown")).toBe(1);
  });

  test("a streaming part with nothing committed yet draws nothing", async () => {
    const app = await openUnit("parts-assistant-text-part");
    expect(app.count("id:parts-assistant-text-part-streaming-held")).toBe(0);
    expect(app.texts().some((text) => text.includes("Looking at the failing step"))).toBe(false);
  });

  test("a sealed part shows its whole text even while the turn still streams (#3277)", async () => {
    const app = await openUnit("parts-assistant-text-part");
    expect(app.count("id:parts-assistant-text-part-sealed")).toBe(1);
    expect(app.texts()).toContain("The second block is still being written");
  });

  test("a generated pull request result is drawn as its card", async () => {
    const app = await openUnit("parts-assistant-text-part");
    expect(app.texts()).toContain("Align zod versions across packages");
    expect(app.texts().some((text) => text.includes('"title"'))).toBe(false);
  });

  test("a ranged part never becomes a card", async () => {
    const app = await openUnit("parts-assistant-text-part");
    expect(app.count("id:parts-assistant-text-part-commit-range")).toBe(1);
    expect(app.texts().some((text) => text.includes('"subject"'))).toBe(true);
  });

  test("a part that is neither text nor reasoning draws nothing", async () => {
    const app = await openUnit("parts-assistant-text-part");
    expect(app.count("id:parts-assistant-text-part-other-type")).toBe(0);
  });

  test("a continued range keeps the gap above its paragraph, as React does", async () => {
    const app = await openUnit("parts-assistant-text-part");
    const first = app.layout("id:parts-assistant-text-part-range");
    const frame = app.layout("id:parts-assistant-text-part-range-frame");
    const continued = app.layout("id:parts-assistant-text-part-range-continues");
    const continuedFrame = app.layout("id:parts-assistant-text-part-range-continues-frame");
    expect(first && frame ? first.y - frame.y : null).toBe(4);
    expect(Math.round(continued && continuedFrame ? continued.y - continuedFrame.y : Number.NaN)).toBe(10);
  });
});

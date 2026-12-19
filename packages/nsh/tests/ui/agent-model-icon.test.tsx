import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { agentModelIconStates } from "../../src/ui/agent-model-icon.states";
import reactDark from "../../units/agent-model-icon/react.dark.layout.json";
import reactLight from "../../units/agent-model-icon/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("AgentModelIcon", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("agent-model-icon", { colorScheme: scheme });
      for (const { id } of agentModelIconStates) {
        const selector = `id:${id}`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        const icon = app.layout(selector);
        expectReactBox({
          id, count: app.count(selector), width: icon?.width, height: icon?.height,
          fill: app.viewStyle(selector)?.backgroundColor ?? null,
        }, {
          id, count: 1, width: expected.bounds.width, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("keeps the glyph at the leading edge even in a narrow or mirrored frame", async () => {
    const app = await openUnit("agent-model-icon");
    for (const { id, width, direction } of agentModelIconStates) {
      const icon = app.layout(`id:${id}`);
      const frame = app.layout(`id:${id}-frame`);
      if (!icon || !frame) throw new Error(`Missing icon or frame for ${id}`);
      expect(icon.width).toBe(13);
      expect(icon.x - frame.x).toBe(direction === "rtl" ? width - icon.width : 0);
    }
  });

  test("renders no text or accessible image for the decorative glyph", async () => {
    const app = await openUnit("agent-model-icon");
    expect(app.texts()).toEqual(reactLight.nodes.flatMap((node: { text: string | null }) => node.text ? [node.text] : []));
    for (const { id } of agentModelIconStates) {
      const node = app.accessibility(`id:${id}`);
      expect(node?.role ?? null).toBeNull();
      expect(node?.name ?? "").toBe("");
    }
  });
});

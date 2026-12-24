import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { usageProgressBarStates } from "../../src/ui/usage-progress-bar.states";
import reactDark from "../../units/usage-progress-bar/react.dark.layout.json";
import reactLight from "../../units/usage-progress-bar/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type LayoutNode = {
  testID: string | null;
  bounds: { width: number; height: number };
  background: string | null;
  text?: string | null;
};

describe("UsageProgressBar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every track and fill matches React's height and color, ${scheme}`, async () => {
      const app = await openUnit("usage-progress-bar", { colorScheme: scheme });
      const nodes: readonly LayoutNode[] = react.nodes;
      for (const { id } of usageProgressBarStates) {
        for (const part of [id, `${id}-fill`]) {
          const expected = nodes.find((node) => node.testID === part);
          if (!expected) throw new Error(`Missing React reference node: ${part}`);
          // A React box without area paints nothing, and the test engine keeps no layout for one.
          if (expected.bounds.width === 0) {
            expect({ part, drawn: app.layout(`id:${part}`) }).toEqual({ part, drawn: null });
            continue;
          }
          expectReactBox({
            id: part,
            height: app.layout(`id:${part}`)?.height,
            fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null,
          }, { id: part, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("reports an unnamed progressbar and draws the rounded value from the inline start", async () => {
    const app = await openUnit("usage-progress-bar");
    for (const { id, direction, value, props } of usageProgressBarStates) {
      const track = app.layout(`id:${id}`);
      const selector = `id:${id}-fill`;
      const fill = app.layout(selector);
      if (track && value === 0) {
        expect({ id, fill }).toEqual({ id, fill: null });
        continue;
      }
      if (!track || !fill) throw new Error(`Missing progressbar layout: ${id}`);
      expect(track.height).toBe(props.className === "h-1.5" ? 6 : 10);
      expect(Math.abs(fill.width - track.width * value / 100)).toBeLessThanOrEqual(1);
      const startGap = direction === "rtl" ? track.x + track.width - (fill.x + fill.width) : fill.x - track.x;
      expect(Math.abs(startGap)).toBeLessThanOrEqual(1);
      const accessible = app.accessibility(selector);
      expect({ role: accessible?.role, name: accessible?.name }).toEqual({ role: "progressbar", name: "" });
    }
  });

  test("draws no visible text, as in React", async () => {
    const app = await openUnit("usage-progress-bar");
    const nodes: readonly LayoutNode[] = reactLight.nodes;
    expect(app.texts()).toEqual(nodes.flatMap((node) => node.text ? [node.text] : []));
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { useFileCanvasStates } from "../../src/ui/use-file-canvas.states";
import reactDark from "../../units/use-file-canvas/react.dark.layout.json";
import reactLight from "../../units/use-file-canvas/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...useFileCanvasStates];

describe("useFileCanvas", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("use-file-canvas", { colorScheme: scheme });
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

  test("the canvas is mounted only while it is shown and a guest editor claims the file", async () => {
    const app = await openUnit("use-file-canvas");
    expect(app.shows("id:use-file-canvas-shown")).toBe(true);
    expect(app.shows("id:use-file-canvas-hidden")).toBe(false);
    expect(app.layout("id:use-file-canvas-shown")?.height).toBeGreaterThanOrEqual(400);
  });
});

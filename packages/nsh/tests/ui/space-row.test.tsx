import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { spaceRowStates } from "../../src/ui/space-row.states";
import reactDark from "../../units/space-row/react.dark.layout.json";
import reactLight from "../../units/space-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...spaceRowStates];
const PARTS = ["name", "meta", "network", "folder", "sheet"];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => PARTS.map((part) => `${id}-${part}`))];

describe("SpaceRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("space-row", { colorScheme: scheme });
      for (const id of ids) {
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

  test("shows React's texts", async () => {
    const app = await openUnit("space-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the folder line shows only when asked for", async () => {
    const app = await openUnit("space-row");
    expect(app.count("id:space-row-folder-folder")).toBe(1);
    expect(app.count("id:space-row-base-folder")).toBe(0);
  });

  test("on a phone the actions open the sheet once", async () => {
    const app = await openUnit("space-row");
    expect(app.accessibility("id:space-row-sheet-sheet")?.name).toBe("Actions for Port the sidebar");
    await app.press("id:space-row-sheet-sheet");
    expect(probeCount(app, "space-row-sheet:sheet:0123456789af")).toBe(1);
  });
});

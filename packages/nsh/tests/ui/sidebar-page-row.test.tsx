import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sidebarPageRowStates } from "../../src/ui/sidebar-page-row.states";
import reactDark from "../../units/sidebar-page-row/react.dark.layout.json";
import reactLight from "../../units/sidebar-page-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = sidebarPageRowStates.flatMap((state) => [state.id, `${state.id}-frame`]);

describe("SidebarPageRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sidebar-page-row", { colorScheme: scheme });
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

  for (const [width, height] of [[1024, 36], [1025, 30]] as const) {
    test(`touch at ${width} px gives a row React's height`, async () => {
      const app = await openUnit("sidebar-page-row", { platform: "ios", width, height: 900 });
      expect(app.layout("id:page-closed")?.height).toBe(height);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("sidebar-page-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an open page is a pressed toggle, a closed one is not", async () => {
    const app = await openUnit("sidebar-page-row");
    expect(app.accessibility("id:page-open")?.pressed).toBe("true");
    expect(app.accessibility("id:page-closed")?.pressed ?? "false").toBe("false");
  });

  test("pressing a row toggles its page once", async () => {
    const app = await openUnit("sidebar-page-row");
    await app.press("id:page-closed");
    expect(probeCount(app, "page-closed-toggle")).toBe(1);
    expect(probeCount(app, "page-open-toggle")).toBe(0);
  });
});

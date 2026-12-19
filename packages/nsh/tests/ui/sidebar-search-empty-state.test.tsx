import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { sidebarSearchEmptyStateStates } from "../../src/ui/sidebar-search-empty-state.states";
import reactDark from "../../units/sidebar-search-empty-state/react.dark.layout.json";
import reactLight from "../../units/sidebar-search-empty-state/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("SidebarSearchEmptyState", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sidebar-search-empty-state", { colorScheme: scheme });
      for (const { id } of sidebarSearchEmptyStateStates) {
        const expected = react.nodes.find((node) => node.testID === id);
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
    const app = await openUnit("sidebar-search-empty-state");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });
});

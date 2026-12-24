import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { usageSidebarStates } from "../../src/ui/usage-sidebar.states";
import reactDark from "../../units/usage-sidebar/react.dark.layout.json";
import reactLight from "../../units/usage-sidebar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = usageSidebarStates.flatMap(({ id }) => [id, `${id}-title`, `${id}-refresh`, `${id}-provider-claude`, `${id}-provider-codex`, `${id}-provider-claude-button`]);
const BASE = "usage-sidebar-base";

describe("UsageSidebar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("usage-sidebar", { colorScheme: scheme });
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
    const app = await openUnit("usage-sidebar");
    const texts = app.texts();
    const parts = reactLight.nodes.filter((node: { testID: string | null }) => !usageSidebarStates.some(({ id }) => id === node.testID));
    for (const node of parts) if (node.text) expect(texts).toContain(node.text);
  });

  test("lists every provider with the total, and marks the selected one", async () => {
    const app = await openUnit("usage-sidebar");
    expect(app.texts()).toContain("Total 25");
    expect(app.accessibility(`id:${BASE}-provider-codex-button`)?.selected).toBe(true);
    expect(app.accessibility(`id:${BASE}-provider-claude-button`)?.selected).toBe(false);
  });

  test("choosing a provider selects it once and reports the choice", async () => {
    const app = await openUnit("usage-sidebar");
    await app.press(`id:${BASE}-provider-claude-button`);
    expect(probeCount(app, `${BASE}:select:claude`)).toBe(1);
    expect(probeCount(app, `${BASE}:item-select`)).toBe(1);
  });

  test("refresh names itself and runs once", async () => {
    const app = await openUnit("usage-sidebar");
    expect(app.accessibility(`id:${BASE}-refresh`)?.label).toBe("Refresh usage");
    await app.press(`id:${BASE}-refresh`);
    expect(probeCount(app, `${BASE}:refresh`)).toBe(1);
  });
});

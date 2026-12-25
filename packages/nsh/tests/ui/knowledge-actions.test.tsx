import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import theme from "../../theme/themes/openchamber.theme.json";
import { knowledgeActionsStates } from "../../src/ui/knowledge-actions.states";
import reactDark from "../../units/knowledge-actions/react.dark.layout.json";
import reactLight from "../../units/knowledge-actions/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const states = [...knowledgeActionsStates];

describe("KnowledgeActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("knowledge-actions", { colorScheme: scheme });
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

  test("shows React's texts", async () => {
    const app = await openUnit("knowledge-actions");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the pin toggle is a pressed-state button named for what a press does", async () => {
    const app = await openUnit("knowledge-actions");
    const unpinned = app.accessibility("id:knowledge-actions-pin");
    expect({ role: unpinned?.role, name: unpinned?.name }).toEqual({ role: "button", name: "Add to this session's context" });
    const pinned = app.accessibility("id:knowledge-actions-pin-pinned");
    expect({ role: pinned?.role, name: pinned?.name }).toEqual({ role: "button", name: "Remove from this session's context" });
  });

  test("keyboard focus fills the pin toggle and the more button", async () => {
    const app = await openUnit("knowledge-actions");
    for (const id of ["knowledge-actions-pin", "knowledge-actions-menu"]) {
      const fill = () => app.viewStyle(`id:${id}`)?.backgroundColor ?? null;
      expect(fill()).toBe(null);
      for (let step = 0; step < 6 && fill() === null; step += 1) await app.keyboard.press("tab");
      expectReactBox({ id, fill: fill() }, { id, fill: theme.cssVars.light["interactive-hover"] });
      await app.keyboard.press("tab");
      expect(fill()).toBe(null);
    }
  });

  test("a press on the pin toggle calls onToggle once", async () => {
    const app = await openUnit("knowledge-actions");
    await app.press("id:knowledge-actions-pin");
    expect(probeCount(app, "toggle:knowledge-actions-pin")).toBe(1);
    expect(probeCount(app, "toggle:knowledge-actions-pin-pinned")).toBe(0);
  });

  test("a finger held on the pin presses nothing, and one held on the more button opens the menu on lifting", async () => {
    const app = await openUnit("knowledge-actions", { platform: "ios", clock: {} });
    const pinned = () => app.accessibility("id:knowledge-actions-pin")?.pressed;
    const before = pinned();
    await app.dragAndHold("id:knowledge-actions-pin", { x: 0 }, { hold: 650 });
    await app.drop();
    await app.clock?.runFor(300);
    expect(pinned()).toBe(before);
    await app.dragAndHold("id:knowledge-actions-menu", { x: 0 }, { hold: 650 });
    expect(app.shows("id:knowledge-actions-menu-item-delete")).toBe(false);
    await app.drop();
    await app.waitFor("id:knowledge-actions-menu-item-delete");
  });

  test("the more button opens the menu with every item, and an item selects once", async () => {
    const app = await openUnit("knowledge-actions");
    const trigger = app.accessibility("id:knowledge-actions-menu");
    expect({ role: trigger?.role, name: trigger?.name }).toEqual({ role: "button", name: "More actions" });
    await app.press("id:knowledge-actions-menu");
    await app.waitFor("id:knowledge-actions-menu-item-delete");
    expect(app.texts()).toContain("Move to the project shared with every machine of this account");
    expect(app.accessibility("id:knowledge-actions-menu-item-archive")?.disabled).toBe(true);
    await app.press("id:knowledge-actions-menu-item-open");
    expect(probeCount(app, "select:knowledge-actions-menu:open")).toBe(1);
  });

  test("a disabled item does nothing when pressed", async () => {
    const app = await openUnit("knowledge-actions");
    await app.press("id:knowledge-actions-menu");
    await app.waitFor("id:knowledge-actions-menu-item-archive");
    await pressDisabled(app, "id:knowledge-actions-menu-item-archive");
    expect(probeCount(app, "select:knowledge-actions-menu:archive")).toBe(0);
  });

  test("Escape closes the menu", async () => {
    const app = await openUnit("knowledge-actions");
    await app.press("id:knowledge-actions-menu");
    await app.waitFor("id:knowledge-actions-menu-item-delete");
    await app.keyboard.press("escape");
    await app.waitFor("id:knowledge-actions-menu-item-delete", { state: "gone" });
  });

  test("a disabled more button opens nothing", async () => {
    const app = await openUnit("knowledge-actions");
    expect(app.accessibility("id:knowledge-actions-menu-disabled")?.disabled).toBe(true);
    await pressDisabled(app, "id:knowledge-actions-menu-disabled");
    await app.wait(50);
    expect(app.count("id:knowledge-actions-menu-disabled-item-open")).toBe(0);
  });

  test("a right click on the row opens its context menu, unless disabled", async () => {
    const app = await openUnit("knowledge-actions");
    await app.rightClick("id:knowledge-actions-context");
    await app.waitFor("id:knowledge-actions-context-item-delete");
    await app.press("id:knowledge-actions-context-item-delete");
    expect(probeCount(app, "select:knowledge-actions-context:delete")).toBe(1);
    await app.rightClick("id:knowledge-actions-context-disabled");
    await app.wait(50);
    expect(app.count("id:knowledge-actions-context-disabled-item-open")).toBe(0);
  });
});

import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { zoneMoveMenuItemsStates } from "../../src/ui/zone-move-menu-items.states";
import interactions from "../../units/zone-move-menu-items/interactions.json";
import reactDark from "../../units/zone-move-menu-items/react.dark.layout.json";
import reactLight from "../../units/zone-move-menu-items/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "zone-move-menu-items";
const zones = ["left", "bottom", "right"] as const;
const labels = {
  en: { trigger: "More actions", left: "Move panel to the left", bottom: "Move panel to the bottom", right: "Move panel to the right" },
  de: { trigger: "Weitere Aktionen", left: "Panel nach links verschieben", bottom: "Panel nach unten verschieben", right: "Panel nach rechts verschieben" },
  ar: { trigger: "إجراءات أخرى", left: "نقل اللوحة إلى اليمين", bottom: "نقل اللوحة إلى الأسفل", right: "نقل اللوحة إلى اليسار" },
};

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("ZoneMoveMenuItems", () => {
  for (const state of zoneMoveMenuItemsStates) {
    test(`draws the available destinations in order with accessible names, ${state.id}`, async () => {
      const app = await openUnit(state.id);
      const trigger = `id:${state.id}-trigger`;
      await app.waitFor(trigger);
      expect(app.texts()).toContain(labels[state.locale].trigger);
      let previousY = -1;
      for (const zone of zones) {
        const row = `id:${state.id}-${zone}`;
        if (!state.open || !state.destinations.includes(zone)) {
          expect(app.count(row)).toBe(0);
          continue;
        }
        await app.waitFor(row);
        const name = state.isContextWindow && zone === "bottom" ? "Move panel to the center" : labels[state.locale][zone];
        expect(app.accessibility(row)).toMatchObject({ role: "menuitem", name, disabled: state.disabled === true });
        const y = app.layout(row)?.y ?? -1;
        expect(y).toBeGreaterThan(previousY);
        previousY = y;
      }
    });
  }

  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React row heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const ids = [`${unit}-left`, `${unit}-bottom`];
      for (const id of ids) {
        expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
        await app.waitFor(`id:${id}`);
      }
      expectHeightsAndFills(app, reference, ids);
      for (const node of reference.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(scenario.from);
      await play(app, scenario.steps);
      if (scenario.id.endsWith("-hover-left")) {
        const fill = reactLight.nodes.find((node: { testID: string }) => node.testID === `${unit}-left`)?.states.hover.background;
        expectReactBox({ id: `${unit}-left`, hover: app.viewStyle(`id:${unit}-left`)?.backgroundColor ?? null }, { id: `${unit}-left`, hover: fill });
      } else if (scenario.id.endsWith("-open")) {
        expect(app.shows(`id:${scenario.from}-bottom`)).toBe(true);
      } else {
        await app.waitFor(`id:${unit}-left`, { state: "gone" });
        await app.waitFor(`id:${unit}-bottom`, { state: "gone" });
      }
      if (scenario.id.endsWith("-escape")) {
        await app.keyboard.press("shift+f10");
        await app.waitFor(`id:${unit}-left`);
      }
      const movedLeft = scenario.id.endsWith("-press-left");
      const movedBottom = scenario.id.endsWith("-keyboard-bottom");
      expect(probeCount(app, "move:terminal:left")).toBe(movedLeft ? 1 : 0);
      expect(probeCount(app, "move:terminal:bottom")).toBe(movedBottom ? 1 : 0);
      expect(probeCount(app, "move:terminal:right")).toBe(0);
      if (movedLeft || movedBottom) {
        await app.rightClick(`id:${unit}-trigger`);
        await app.waitFor(`id:${unit}-right`);
        expect(app.count(`id:${unit}-${movedLeft ? "left" : "bottom"}`)).toBe(0);
      }
    });
  }

  test("moves the requested mode to the right", async () => {
    const fixture = `${unit}-from-left`;
    const app = await openUnit(fixture);
    await app.press(`id:${fixture}-right`);
    expect(probeCount(app, "move:git:right")).toBe(1);
    await app.waitFor(`id:${fixture}-right`, { state: "gone" });
  });

  test("moving to the center uses the bottom zone", async () => {
    const fixture = `${unit}-detached`;
    const app = await openUnit(fixture);
    await app.press(`id:${fixture}-bottom`);
    expect(probeCount(app, "move:terminal:bottom")).toBe(1);
    await app.waitFor(`id:${fixture}-bottom`, { state: "gone" });
    await app.rightClick(`id:${fixture}-trigger`);
    await app.waitFor(`id:${fixture}-right`);
    expect(app.count(`id:${fixture}-bottom`)).toBe(0);
  });

  test("the unavailable group takes no press", async () => {
    const fixture = `${unit}-disabled`;
    const app = await openUnit(fixture);
    for (const zone of ["left", "bottom"] as const) {
      const row = `id:${fixture}-${zone}`;
      await expect(app.press(row)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `move:terminal:${zone}`)).toBe(0);
      expect(app.shows(row)).toBe(true);
    }
  });
});

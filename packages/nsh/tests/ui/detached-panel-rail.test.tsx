import { describe, expect, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { detachedPanelRailActions, detachedPanelRailStates } from "../../src/ui/detached-panel-rail.states";
import interactions from "../../units/detached-panel-rail/interactions.json";
import reactDark from "../../units/detached-panel-rail/react.dark.layout.json";
import reactLight from "../../units/detached-panel-rail/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const base = "detached-panel-rail-base";
const horizontal = "detached-panel-rail-horizontal";
const rtl = "detached-panel-rail-rtl";
const labels = {
  show: "Afficher la fenêtre du panneau",
  return: "Ramener le panneau dans cette fenêtre",
};
const selector = (id: string) => `id:${id}`;
const button = (rail: string, action: typeof detachedPanelRailActions[number]) => selector(`${rail}-${action}`);

async function openRail(options: Omit<OpenOptions, "host"> = {}, params: Record<string, string> = {}) {
  const app = await openUnit("detached-panel-rail", options, params);
  await app.waitFor(selector(base));
  return app;
}

async function expectClosed(app: App, id: string) {
  await app.waitUntil(() => !app.shows(selector(id)));
}

describe("DetachedPanelRail", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openRail({ colorScheme: scheme });
      expectReferenceBoxes(app, react);
      for (const { id } of detachedPanelRailStates) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
        expect(app.layout(selector(id))).not.toBeNull();
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openRail();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toEqual([]);
  });

  test("names the landmark and both controls, with only Show marked pressed", async () => {
    const app = await openRail();
    for (const { id } of detachedPanelRailStates) {
      expect(app.accessibility(selector(id))).toMatchObject({ role: "navigation", name: "Surfaces du panneau" });
      for (const action of detachedPanelRailActions) {
        const control = button(id, action);
        const node = app.accessibility(control);
        expect(node).toMatchObject({ role: "button", name: labels[action] });
        expect(node?.pressed ?? null).toBe(action === "show" ? "true" : null);
        expect(app.enabled(control)).toBe(true);
      }
    }
  });

  test("the vertical rail stacks the actions, and RTL mirrors the horizontal rail", async () => {
    const app = await openRail();
    expect(app.layout(button(base, "show"))!.y).toBeLessThan(app.layout(button(base, "return"))!.y);
    expect(app.layout(button(horizontal, "show"))!.x).toBeLessThan(app.layout(button(horizontal, "return"))!.x);
    expect(app.layout(button(rtl, "show"))!.x).toBeGreaterThan(app.layout(button(rtl, "return"))!.x);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openRail({ clock: {} });
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        else if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
        else if ("press" in step) await app.press(selector(step.press));
        else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }
      const invokesWindowActions = id.endsWith("-actions");
      for (const state of detachedPanelRailStates) {
        for (const action of detachedPanelRailActions) {
          expect(probeCount(app, `${state.id}-${action}`)).toBe(invokesWindowActions && state.id === from ? 1 : 0);
        }
      }
      if (id.endsWith("-show-hint")) {
        expect(app.texts()).toContain(labels.show);
        const triggerBox = app.layout(button(from, "show"))!;
        const hintBox = app.layout(selector(`${from}-show-tooltip`))!;
        expect(triggerBox.x - hintBox.x - hintBox.width).toBe(8);
      } else if (id.endsWith("-return-hint")) {
        expect(app.texts()).toContain(labels.return);
        const triggerBox = app.layout(button(from, "return"))!;
        const hintBox = app.layout(selector(`${from}-return-tooltip`))!;
        expect(triggerBox.y - hintBox.y - hintBox.height).toBe(8);
      } else {
        for (const action of detachedPanelRailActions) await expectClosed(app, `${from}-${action}-tooltip`);
      }
    });
  }

  test("hover waits for the tooltip delay and moving away closes it", async () => {
    const app = await openRail({ clock: {} });
    const tooltip = `${base}-show-tooltip`;
    await app.hover(button(base, "show"));
    await app.clock?.runFor(100);
    expect(app.shows(selector(tooltip))).toBe(false);
    await app.waitFor(selector(tooltip));
    await app.hover(selector("fixture"));
    await expectClosed(app, tooltip);
  });

  test("touch on the desktop also shows the held hint without running the action", async () => {
    const app = await openRail({ platform: "linux", clock: {} });
    const tooltip = `${base}-return-tooltip`;
    await app.touch([{ id: 1, actions: [{ type: "down", target: button(base, "return") }, { type: "pause", duration: 650 }] }]);
    await app.waitFor(selector(tooltip));
    expect(app.texts()).toContain(labels.return);
    expect(probeCount(app, `${base}-return`)).toBe(0);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    await app.clock?.runFor(1800);
    expect(app.shows(selector(tooltip))).toBe(false);
    await app.press(button(base, "return"));
    expect(probeCount(app, `${base}-return`)).toBe(1);
  });

  test("without a window owner, neither action runs", async () => {
    const app = await openRail({}, { noWindowOwner: "true" });
    for (const action of detachedPanelRailActions) {
      await app.press(button(base, action));
      expect(probeCount(app, `${base}-${action}`)).toBe(0);
    }
  });
});

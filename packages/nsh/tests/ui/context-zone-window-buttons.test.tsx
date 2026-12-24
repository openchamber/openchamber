import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { contextZoneWindowButtonsStates } from "../../src/ui/context-zone-window-buttons.states";
import interactions from "../../units/context-zone-window-buttons/interactions.json";
import reactDark from "../../units/context-zone-window-buttons/react.dark.layout.json";
import reactLight from "../../units/context-zone-window-buttons/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "context-zone-window-buttons";
const base = `${unit}-base`;
const detach = "افتح اللوحة في نافذة مستقلة";
const expand = "توسيع اللوحة";
const collapse = "طي اللوحة";

function expectButton(app: App, id: string, label: string) {
  const button = app.accessibility(`id:${id}`);
  expect(button?.role).toBe("button");
  expect(button?.name).toBe(label);
  expect(button?.disabled).toBe(false);
}

describe("ContextZoneWindowButtons", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`controls and frames match React's height, fill and texts in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      await app.waitFor(`id:${base}-expand`);
      expectReferenceBoxes(app, reference);
      const texts = app.texts();
      for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("labels and roles reflect the available actions in every frame", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}-expand`);
    for (const { id, props } of contextZoneWindowButtonsStates) {
      expectButton(app, `${id}-detach`, detach);
      if (props.expandable) expectButton(app, `${id}-expand`, props.expanded ? collapse : expand);
      else expect(app.shows(`id:${id}-expand`)).toBe(false);
    }
    expect(app.layout(`id:${unit}-rtl-detach`)?.x).toBeGreaterThan(app.layout(`id:${unit}-rtl-expand`)?.x ?? 0);
  });

  test("unavailable actions have no button, focus stop or press handler", async () => {
    const app = await openUnit(unit, { clock: {} }, { detach: "unavailable" });
    await app.waitFor(`id:${base}-expand`);
    for (const { id } of contextZoneWindowButtonsStates) expect(app.shows(`id:${id}-detach`)).toBe(false);
    expect(app.shows(`id:${unit}-fixed-expand`)).toBe(false);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.waitUntil(() => probeCount(app, `${base}:expand`) === 1);
    expect(probeCount(app, `${base}:detach`)).toBe(0);
    expect(probeCount(app, `${unit}-fixed:expand`)).toBe(0);
    expectButton(app, `${base}-expand`, collapse);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { clock: {} });
      await app.waitFor(`id:${from}`);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      switch (id) {
        case `${unit}-detach-hover`:
          expect(app.texts()).toContain(detach);
          break;
        case `${unit}-collapse-hover-rtl`:
          expect(app.texts()).toContain(collapse);
          expectButton(app, `${from}-expand`, collapse);
          await app.waitUntil(() => probeCount(app, `${from}:expand`) === 1);
          break;
        case `${unit}-focus-expand`:
          expect(app.texts()).toContain(expand);
          break;
        case `${unit}-dismiss-hint`:
          await app.waitUntil(() => !app.shows(`id:${from}-detach-tooltip`));
          expect(probeCount(app, `${from}:detach`)).toBe(0);
          break;
        case `${unit}-keyboard-toggle`:
          await app.waitUntil(() => probeCount(app, `${from}:expand`) === 1);
          expect(probeCount(app, `${from}:detach`)).toBe(1);
          expectButton(app, `${from}-expand`, collapse);
          break;
        case `${unit}-detach-press`:
          await app.waitUntil(() => probeCount(app, `${from}:detach`) === 1);
          expect(probeCount(app, `${from}:expand`)).toBe(0);
          break;
      }
    });
  }

  for (const [shortcut, label] of [["default", "⌘ + ⇧ + F"], ["custom", "F12, F11"]] as const) {
    test(`the expand hint shows the ${shortcut} binding`, async () => {
      const app = await openUnit(unit, { clock: {} }, { shortcut });
      await app.waitFor(`id:${base}-expand`);
      await app.hover(`id:${base}-expand`);
      await app.waitFor(`id:${base}-expand-tooltip`);
      expect(app.texts()).toContain(label);
      expectButton(app, `${base}-expand`, expand);
    });
  }

  test("a touch long press shows the detach label without detaching", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.waitFor(`id:${base}-detach`);
    await app.dragAndHold(`id:${base}-detach`, { x: 0 }, { hold: 650 });
    await app.waitFor(`id:${base}-detach-tooltip`);
    expect(app.texts()).toContain(detach);
    await app.drop();
    expect(probeCount(app, `${base}:detach`)).toBe(0);
    await app.waitUntil(() => !app.shows(`id:${base}-detach-tooltip`));
  });
});

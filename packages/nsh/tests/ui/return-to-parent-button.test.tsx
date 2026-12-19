import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { returnToParentButtonStates } from "../../src/ui/return-to-parent-button.states";
import reactDark from "../../units/return-to-parent-button/react.dark.layout.json";
import reactLight from "../../units/return-to-parent-button/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "return-to-parent-button";
const base = `${unit}-base`;
const label = "Retour à la session parente";
const named = "Retourner à : Plan de migration";

describe("ReturnToParentButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, props } of returnToParentButtonStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!props.parentSession || props.hidden) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only a visible child with a resolved parent exposes a button and a back handler", async () => {
    const app = await openUnit(unit);
    for (const { id, props } of returnToParentButtonStates) {
      const visible = Boolean(props.parentSession && !props.hidden);
      if (visible) {
        expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: label, disabled: false });
        expect(probeCount(app, `${id}:back:registered`)).toBe(1);
      } else {
        expect(app.count(`id:${id}`)).toBe(0);
        expect(probeCount(app, `${id}:back:registered`)).toBe(0);
        expect(probeCount(app, `${id}:openSession`)).toBe(0);
      }
    }
  });

  for (const [state, tooltip] of [
    ["base", named],
    ["unnamed", label],
    ["narrow", "Retourner à : Révision de la navigation et des raccourcis clavier"],
    ["rtl", named],
  ] as const) {
    test(`hover shows the ${state} tooltip below the button after 300 ms`, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      const trigger = `id:${unit}-${state}`;
      const popup = `${trigger}-tooltip`;
      await app.hover(trigger);
      await app.clock?.runFor(299);
      expect(app.shows(popup)).toBe(false);
      await app.clock?.runFor(301);
      expect(app.shows(popup)).toBe(true);
      expect(app.texts()).toContain(tooltip);
      const anchor = app.layout(trigger);
      expect(app.layout(popup)?.y).toBe(anchor!.y + anchor!.height + 6);
      expect(probeCount(app, `${unit}-${state}:openSession`)).toBe(0);
    });
  }

  test("Tab shows the tooltip and Escape dismisses it without navigating", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.keyboard.press("tab");
    expect(probeCount(app, `${base}:focus`)).toBe(1);
    await app.clock?.runFor(300);
    expect(app.shows(`id:${base}-tooltip`)).toBe(true);
    await app.keyboard.press("escape");
    await app.clock?.runFor(300);
    expect(app.shows(`id:${base}-tooltip`)).toBe(false);
    expect(app.shows(`id:${base}`)).toBe(true);
    expect(probeCount(app, `${base}:openSession`)).toBe(0);
  });

  test("the host cannot use a hidden child's back callback, and gets it back when shown", async () => {
    const app = await openUnit(unit, {}, { case: `${unit}-lifecycle` });
    await app.press(`id:${base}-toggle`);
    expect(app.shows(`id:${base}`)).toBe(false);
    await app.press(`id:${base}-back`);
    expect(probeCount(app, `${base}:openSession`)).toBe(0);
    await app.press(`id:${base}-toggle`);
    expect(app.shows(`id:${base}`)).toBe(true);
    await app.press(`id:${base}-back`);
    expect(probeCount(app, `${base}:destination:${base}-parent:/workspace/parent`)).toBe(1);
  });

  test("a held touch opens the tooltip and releasing it starts the close timer", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    if (!headless(app)) return;
    await app.touch([{ id: 1, actions: [{ type: "down", target: `id:${base}` }] }]);
    await app.clock?.runFor(950);
    expect(app.shows(`id:${base}-tooltip`)).toBe(true);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    await app.clock?.runFor(1000);
    expect(app.shows(`id:${base}-tooltip`)).toBe(true);
    await app.clock?.runFor(750);
    expect(app.shows(`id:${base}-tooltip`)).toBe(false);
    expect(probeCount(app, `${base}:openSession`)).toBe(0);
  });

  for (const key of ["enter", "space", "f2", "pointer"] as const) {
    test(`${key} opens the parent in its own directory exactly once`, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      if (key === "pointer") {
        await app.hover(`id:${base}`);
        await app.clock?.runFor(600);
        expect(app.shows(`id:${base}-tooltip`)).toBe(true);
        await app.press(`id:${base}`);
      } else {
        await app.keyboard.press("tab");
        await app.keyboard.press(key);
      }
      await app.waitUntil(() => !app.shows(`id:${base}`));
      expect(app.shows(`id:${base}-tooltip`)).toBe(false);
      expect(probeCount(app, `${base}:openSession`)).toBe(1);
      expect(probeCount(app, `${base}:destination:${base}-parent:/workspace/parent`)).toBe(1);
      expect(probeCount(app, `${base}:back:cleared`)).toBeGreaterThan(0);
    });
  }
});

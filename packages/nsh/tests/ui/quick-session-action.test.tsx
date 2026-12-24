import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { quickSessionActionFixtureStates } from "../../src/ui/quick-session-action.states";
import interactions from "../../units/quick-session-action/interactions.json";
import reactDark from "../../units/quick-session-action/react.dark.layout.json";
import reactLight from "../../units/quick-session-action/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "quick-session-action";
const base = `${unit}-base`;
const selector = (id: string) => `id:${id}`;
const popup = (id: string) => selector(`${id}-tooltip`);

describe("QuickSessionAction", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every gallery button and icon has React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, locale } of quickSessionActionFixtureStates()) {
        await app.waitFor(selector(id));
        for (const part of [id, `${id}-icon`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          expect(expected).toBeDefined();
          expectReactBox({ id: expected?.testID, height: app.layout(selector(part))?.height }, { id: expected?.testID, height: expected?.bounds.height });
          expectReactBox({ id: part, fill: app.viewStyle(selector(part))?.backgroundColor ?? null }, {
            id: part, fill: expected?.background ?? null,
          });
        }
        expect(app.accessibility(selector(id))).toMatchObject({
          role: "button", label: locale === "ar" ? "أرشفة" : "Archive",
        });
        expect(app.enabled(selector(id))).toBe(true);
      }
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const { steps } = scenario;
      // The test host drops a key press's modifiers, so Shift is held by the state, as the app's rows hold it.
      const shift = steps.some((step) => "key" in step && step.key === "Shift+Enter");
      const from = shift ? `${unit}-delete` : scenario.from;
      const app = await openUnit(unit, { clock: {} }, { state: from });
      await app.waitFor(selector(from));
      expect(app.shows(popup(from))).toBe(false);

      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("key" in step && step.key) await app.keyboard.press(shift ? step.key.toLowerCase().replace("shift+", "") : step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(selector(step.waitFor.replace(scenario.from, from)));
      }

      const archive = steps.some((step) => step.waitFor === `${scenario.from}-archive-called`);
      const remove = steps.some((step) => step.waitFor === `${scenario.from}-delete-called`);
      const pointer = steps.some((step) => "press" in step && step.press);
      expect(probeCount(app, `${from}:archive`)).toBe(Number(archive));
      expect(probeCount(app, `${from}:delete`)).toBe(Number(remove));
      expect(probeCount(app, `${from}:pointerdown`)).toBe(Number(pointer));
      if (pointer) {
        // `press` is a finger to the app, `drag` is the mouse.
        await app.drag(selector(from), { x: 0, y: 0 });
        expect(probeCount(app, `${from}:pointerdown`)).toBe(2);
      }
      expect(probeCount(app, `${from}:mousedown`)).toBe(Number(pointer));

      if (archive || remove || steps.some((step) => "key" in step && step.key === "Escape")) {
        await app.waitUntil(() => !app.shows(popup(from)));
      } else {
        const rtl = from === `${unit}-rtl`;
        expect(app.texts()).toContain(rtl ? "أرشفة" : "Archive");
        if (rtl) expect(app.texts()).toContain("Ctrl+Alt+Shift+Backspace");
        else if (from === base) expect(app.texts()).toContain("Ctrl+Shift+A");
        else expect(app.texts()).not.toContain("Ctrl+Shift+A");
        const tooltip = app.layout(popup(from));
        const trigger = app.layout(selector(from));
        expect(tooltip && trigger ? trigger.y - tooltip.y - tooltip.height : null).toBe(6);
      }
    });
  }

  test("shift-held mode names Delete and leaves the archive shortcut out of the tooltip", async () => {
    const id = `${unit}-open-delete`;
    const app = await openUnit(unit, {}, { state: id });
    await app.waitFor(popup(id));
    expect(app.accessibility(selector(id))).toMatchObject({ role: "button", label: "Delete" });
    expect(app.texts()).toContain("Delete");
    expect(app.texts()).not.toContain("Archive");
    expect(app.texts()).not.toContain("Ctrl+Shift+A");

    const closed = `${unit}-delete`;
    const pressable = await openUnit(unit, {}, { state: closed });
    await pressable.press(selector(closed));
    await pressable.waitFor(selector(`${closed}-delete-called`));
    expect(probeCount(pressable, `${closed}:delete`)).toBe(1);
    expect(probeCount(pressable, `${closed}:archive`)).toBe(0);
  });

  test("a released Shift cannot delete from a stale pointer-down modifier", async () => {
    const app = await openUnit(unit, {}, { state: base, releaseShiftOnDown: "true" });
    expect(app.accessibility(selector(base))).toMatchObject({ role: "button", label: "Delete" });
    await app.keyboard.down("shift");
    try {
      await app.press(selector(base));
    } finally {
      await app.keyboard.up("shift");
    }
    await app.waitFor(selector(`${base}-archive-called`));
    expect(app.accessibility(selector(base))).toMatchObject({ role: "button", label: "Archive" });
    expect(probeCount(app, `${base}:archived-with-stale-shift`)).toBe(1);
    expect(probeCount(app, `${base}:archive`)).toBe(1);
    expect(probeCount(app, `${base}:delete`)).toBe(0);
  });

  test("touch shows the tooltip only after a hold and dismisses it after release without activation", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} }, { state: base });
    await app.touch([{ id: 1, actions: [{ type: "down", target: selector(base) }] }]);
    await app.wait(500);
    expect(app.shows(popup(base))).toBe(false);
    await app.waitFor(popup(base));
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    await app.wait(1200);
    expect(app.shows(popup(base))).toBe(true);
    await app.waitUntil(() => !app.shows(popup(base)));
    expect(probeCount(app, `${base}:archive`)).toBe(0);
    expect(probeCount(app, `${base}:delete`)).toBe(0);
    await app.press(selector(base));
    await app.waitFor(selector(`${base}-archive-called`));
    expect(probeCount(app, `${base}:archive`)).toBe(1);
    expect(probeCount(app, `${base}:delete`)).toBe(0);
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { backgroundWorkButtonStates } from "../../src/ui/background-work-button.states";
import interactions from "../../units/background-work-button/interactions.json";
import reactDark from "../../units/background-work-button/react.dark.layout.json";
import reactLight from "../../units/background-work-button/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "background-work-button";
const base = `${unit}-base`;
const initial = `${unit}-open-tooltip`;
const french = "Passer en arrière-plan : l'agent cesse d'attendre et continue";
const selector = (id: string) => `id:${id}`;
const scenarios: readonly {
  id: string;
  from: string;
  steps: readonly { hover?: string; key?: string; press?: string; waitFor?: string }[];
}[] = interactions;

describe("BackgroundWorkButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
      await app.waitFor(selector(initial));
      for (const id of [...backgroundWorkButtonStates.flatMap((state) => [state.id, `${state.id}-frame`]), initial]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        const bounds = app.layout(selector(id));
        const last = id === initial ? app.layout(`${selector(id)} >> text:Ctrl + Shift + Page Up`) : null;
        const first = id === initial ? app.layout(`${selector(id)} >> text:${french}`) : null;
        const text = first && last ? last.x + last.width - first.x : 0;
        const reactText = id === initial ? expected?.textBounds?.width ?? 0 : 0;
        if (id === initial) expect([text > 0, reactText > 0]).toEqual([true, true]);
        expectReactBox({ id, width: (bounds?.width ?? 0) - text, height: bounds?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, {
          id, width: (expected?.bounds.width ?? 0) - reactText, height: expected?.bounds.height, fill: expected?.background,
        });
      }

      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === base);
      await app.hover(selector(base));
      expectReactBox({ id: base, hover: app.viewStyle(selector(base))?.backgroundColor ?? null }, {
        id: base, hover: expected?.states.hover.background,
      });
    });
  }

  test("shows React's tooltip text and names every button in the current locale", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await app.waitUntil(() => app.accessibility(selector(base))?.name === french);
    await app.waitFor(selector(initial));
    const texts = app.texts().join("");
    const tooltipTextNodes = reactLight.nodes.filter((node: { text: string | null }) => node.text);
    expect(tooltipTextNodes.length).toBeGreaterThan(0);
    for (const node of tooltipTextNodes) expect(texts).toContain(node.text);
    for (const { id, disabled } of backgroundWorkButtonStates) {
      const control = app.accessibility(selector(id));
      expect(control).toMatchObject({ role: "button", name: french });
      expect(control?.disabled ?? false).toBe(disabled ?? false);
    }
  });

  test("presses each enabled button once and leaves the parent alone", async () => {
    const app = await openUnit(unit, { platform: "linux" }, { interactive: "true", locale: "en" });
    for (const { id, disabled } of backgroundWorkButtonStates) {
      if (disabled) await expect(app.press(selector(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      else await app.press(selector(id));
      expect(probeCount(app, `${id}:onClick`)).toBe(disabled ? 0 : 1);
    }
    expect(probeCount(app, `${base}:parent`)).toBe(0);
  });

  for (const { id, from, steps } of scenarios) {
    test(id, async () => {
      const app = await openUnit(from, { platform: "linux", clock: {} }, { locale: "en" });
      for (const step of steps) {
        if (step.hover) await app.hover(selector(step.hover));
        if (step.press) await app.press(selector(step.press));
        if (step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      const tooltip = selector(`${from}-tooltip`);
      const activation = steps.some((step) => step.press || step.key === "Enter" || step.key === "Space");
      if (activation || id === `${unit}-dismissed` || from.endsWith("-disabled")) {
        await app.waitUntil(() => !app.shows(tooltip));
        expect(probeCount(app, `${from}:onClick`)).toBe(activation ? 1 : 0);
      } else {
        expect(app.shows(tooltip)).toBe(true);
        const expected = backgroundWorkButtonStates.find((state) => state.id === from)?.shortcut ?? "Ctrl + Shift + B";
        expect(app.texts().join("")).toContain(expected);
      }
      expect(probeCount(app, `${base}:parent`)).toBe(0);
    });
  }

  test("hover waits 750 ms and hides on leaving before any action runs", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} }, { interactive: "true", locale: "en" });
    const tooltip = selector(`${base}-tooltip`);
    await app.hover(selector(base));
    await app.clock?.runFor(700);
    expect(app.shows(tooltip)).toBe(false);
    await app.clock?.runFor(100);
    expect(app.shows(tooltip)).toBe(true);
    await app.hover(selector(`${unit}-intrinsic-frame`));
    await app.waitUntil(() => !app.shows(tooltip));
    expect(probeCount(app, `${base}:onClick`)).toBe(0);
  });

  test("touch input on a desktop-sized surface shows the hint, suppresses the held press, and allows the next tap", async () => {
    const app = await openUnit(base, { platform: "linux", clock: {} }, { interactive: "true", locale: "en" });
    if (!headless(app)) return;
    const tooltip = selector(`${base}-tooltip`);
    await app.touch([{ id: 1, actions: [{ type: "down", target: selector(base) }, { type: "pause", duration: 700 }, { type: "up" }] }]);
    expect(app.shows(tooltip)).toBe(true);
    expect(probeCount(app, `${base}:onClick`)).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(tooltip)).toBe(false);
    await app.press(selector(base));
    expect(probeCount(app, `${base}:onClick`)).toBe(1);
  });

  test("a touch moving outside the hold tolerance does not open the tooltip", async () => {
    const app = await openUnit(base, { platform: "linux", clock: {} }, { interactive: "true", locale: "en" });
    if (!headless(app)) return;
    await app.touch([{ id: 1, actions: [
      { type: "down", target: selector(base), position: { x: 12, y: 12 } },
      { type: "move", position: { x: 26, y: 12 } },
      { type: "pause", duration: 700 },
      { type: "cancel" },
    ] }]);
    expect(app.shows(selector(`${base}-tooltip`))).toBe(false);
    expect(probeCount(app, `${base}:onClick`)).toBe(0);
  });
});

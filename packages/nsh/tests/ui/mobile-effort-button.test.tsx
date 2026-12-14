import { describe, expect, test } from "nsh/test";

import { mobileEffortButtonDefaultState, mobileEffortButtonStandaloneStates } from "../../src/ui/mobile-effort-button.states";
import interactions from "../../units/mobile-effort-button/interactions.json";
import reactDark from "../../units/mobile-effort-button/react.dark.layout.json";
import reactLight from "../../units/mobile-effort-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "mobile-effort-button";
const base = `${unit}-base`;
const cycledNames = ["Thinking: Default", "Thinking: Low", "Thinking: High", "Thinking: Max"];

describe("MobileEffortButton", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default, narrow and RTL controls have React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      expectHeightsAndFills(app, reference, mobileEffortButtonDefaultState.frames.map(({ id }) => id));
      for (const { id } of mobileEffortButtonDefaultState.frames) {
        expect(app.accessibility(`id:${id}`)).toMatchObject({
          role: "button", name: mobileEffortButtonDefaultState.accessibleName, disabled: false,
        });
      }
    });

    for (const { id, from, steps } of interactions) {
      test(`${id}, ${scheme}`, async () => {
        const app = await openUnit(unit, { colorScheme: scheme });
        let presses = 0;
        for (const step of steps) {
          if ("press" in step) {
            await app.press(`id:${step.press}`);
            presses += 1;
          } else if ("hover" in step) {
            await expectHoverFill(app, reference, step.hover);
          } else {
            await app.keyboard.press(step.key.toLowerCase());
          }
        }
        expect(app.accessibility(`id:${from}`)?.name).toBe(cycledNames[presses]);
        expect(probeCount(app, `${from}:onCycleThinking`)).toBe(presses);
        expect(probeCount(app, `${from}:onOpenThinking`)).toBe(0);
        if (steps.some((step) => "key" in step && step.key === "Tab")) expect(probeCount(app, `${from}:focus`)).toBe(1);
      });
    }
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts().map((text) => text.toLowerCase());
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text.toLowerCase());
  });

  for (const { frames, accessibleName } of mobileEffortButtonStandaloneStates) {
    const { id, className } = frames[0];
    test(`renders ${id} with the expected accessible name or hides the control`, async () => {
      const app = await openUnit(id);
      const button = `id:${id}`;
      if (accessibleName === null) {
        expect(app.accessibility(button)).toBeNull();
        await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
        expect(probeCount(app, `${id}:onCycleThinking`)).toBe(0);
        expect(probeCount(app, `${id}:onOpenThinking`)).toBe(0);
        return;
      }
      await app.waitUntil(() => app.accessibility(button)?.name === accessibleName);
      expect(app.accessibility(button)).toMatchObject({ role: "button", name: accessibleName, disabled: false });
      expect(app.layout(button)?.height).toBe(className ? 32 : 36);
    });
  }

  test("a hold opens thinking once without cycling, and the next tap still cycles", async () => {
    const app = await openUnit(unit);
    await app.longPress(`id:${base}`);
    expect(probeCount(app, `${base}:onOpenThinking`)).toBe(1);
    expect(probeCount(app, `${base}:onCycleThinking`)).toBe(0);
    expect(app.accessibility(`id:${base}`)?.name).toBe("Thinking: Default");
    await app.press(`id:${base}`);
    expect(probeCount(app, `${base}:onOpenThinking`)).toBe(1);
    expect(probeCount(app, `${base}:onCycleThinking`)).toBe(1);
  });

  test("leaving before the hold threshold cancels both actions", async () => {
    const app = await openUnit(unit);
    await app.drag(`id:${base}`, { x: 100, y: 0 }, { hold: 100 });
    expect(probeCount(app, `${base}:onOpenThinking`)).toBe(0);
    expect(probeCount(app, `${base}:onCycleThinking`)).toBe(0);
  });
});

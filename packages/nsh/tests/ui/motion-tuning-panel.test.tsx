import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { motionTuningPanelStates } from "../../src/ui/motion-tuning-panel.states";
import interactions from "../../units/motion-tuning-panel/interactions.json";
import reactDark from "../../units/motion-tuning-panel/react.dark.layout.json";
import reactLight from "../../units/motion-tuning-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "motion-tuning-panel";
const defaults = `${unit}-default`;
const narrow = `${unit}-narrow`;
const closed = `${unit}-closed`;

/** From the default 110 ms to 150 ms, the middle of the 248 px track. The host presses no bare track. */
const TO_MIDDLE = 33;

async function play(app: App, name: string) {
  const scenario = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!scenario) throw new Error(`Missing interaction: ${name}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press?.endsWith("-fade")) await app.drag(`id:${step.press} >> role:adjustable`, { x: TO_MIDDLE });
    else if ("press" in step) await app.press(`id:${step.press}`);
    if ("hover" in step) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key !== undefined) {
      const key = step.key === "Control+Alt+m" ? "ctrl+alt+m" : step.key.toLowerCase().replace(/^arrow/u, "");
      await app.keyboard.press(key);
    }
    if ("waitFor" in step && step.waitFor !== undefined) {
      const selector = `id:${step.waitFor}`;
      await app.waitUntil(() => app.count(selector) === 1);
    }
  }
}

describe("MotionTuningPanel", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the reference states in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitUntil(() => app.texts().includes("Українська"));
      expectHeightsAndFills(app, reference);
      for (const { id, props } of motionTuningPanelStates) {
        expect(app.count(`id:${id}`)).toBe(props.open ? 1 : 0);
      }
      for (const { text } of reference.nodes) {
        if (text) expect(app.texts()).toContain(text);
      }
    });
  }

  test("exposes the named buttons and all five adjustable controls to screen readers", async () => {
    const app = await openUnit(unit);
    for (const action of ["Reset", "Close"]) {
      expect(app.accessibility(`id:${defaults}-${action.toLowerCase()}`)).toMatchObject({
        role: "button",
        name: action,
        disabled: false,
      });
    }
    for (const label of ["Duration 0.24s", "Bounce 0.08", "Duration 0.2s", "Bounce 0", "Popup fade out 110ms"]) {
      expect(app.accessibility(`id:${defaults}-frame >> role:adjustable[${label}]`)).toMatchObject({ role: "adjustable", label, disabled: false });
    }
    expect(app.count(`id:${closed}-reset`)).toBe(0);
    expect(app.count(`id:${closed}-close`)).toBe(0);
  });

  test("hovering Reset does not apply or reset tuning", async () => {
    const app = await openUnit(unit);
    await play(app, "reset-hover");
    expect(probeCount(app, `${defaults}:apply:true`)).toBe(0);
    expect(probeCount(app, `${defaults}:reset`)).toBe(0);
  });

  test("Reset restores every default and clears stored tuning once", async () => {
    const app = await openUnit(unit);
    expect(probeCount(app, `${narrow}:apply:false`)).toBe(1);
    expect(probeCount(app, `${narrow}:tuning:0.8:0.4:0.1:0:300`)).toBe(1);
    await play(app, "reset-to-defaults");
    for (const label of ["Duration 0.24s", "Bounce 0.08", "Duration 0.2s", "Bounce 0", "Popup fade out 110ms"]) {
      expect(app.count(`role:adjustable[${label}]`)).toBe(3);
    }
    expect(probeCount(app, `${narrow}:reset`)).toBe(1);
    expect(probeCount(app, `${narrow}:apply:true`)).toBe(0);
  });

  test("pressing the middle of the fade track changes only the fade", async () => {
    const app = await openUnit(unit);
    await play(app, "fade-track-press");
    expect(app.accessibility("label:Popup fade out 150ms")).toMatchObject({ role: "adjustable" });
    expect(probeCount(app, `${defaults}:tuning:0.24:0.08:0.2:0:150`)).toBe(1);
    expect(probeCount(app, `${defaults}:apply:true`)).toBeGreaterThan(0);
  });

  test("keyboard focus reaches the first slider and an arrow changes its spring by one step", async () => {
    const app = await openUnit(unit);
    await play(app, "duration-keyboard");
    expect(app.accessibility("label:Duration 0.25s")).toMatchObject({ role: "adjustable" });
    expect(probeCount(app, `${defaults}:tuning:0.25:0.08:0.2:0:110`)).toBe(1);
    expect(probeCount(app, `${defaults}:apply:true`)).toBe(1);
    await app.keyboard.press("home");
    expect(app.count("role:adjustable[Duration 0.1s]")).toBe(2);
    await app.keyboard.press("down");
    expect(probeCount(app, `${defaults}:apply:true`)).toBe(2);
    await app.keyboard.press("end");
    expect(app.count("role:adjustable[Duration 0.8s]")).toBe(2);
  });

  // The test host reaches this slider neither by a press nor by Tab, and has no right-to-left layout to mirror it.
  test.todo("Left raises the fade in the right-to-left panel");

  test("dragging the fade slider of the right-to-left panel changes that panel alone", async () => {
    const app = await openUnit(unit);
    const slider = `id:${unit}-rtl-fade >> role:adjustable`;
    const before = app.accessibility(slider);
    const others = app.accessibility(`id:${defaults}-fade >> role:adjustable`);
    expect(before).toBeDefined();
    await app.drag(slider, { x: TO_MIDDLE });
    expect(app.accessibility(slider)).not.toEqual(before);
    expect(app.accessibility(`id:${defaults}-fade >> role:adjustable`)).toEqual(others);
    expect(probeCount(app, `${unit}-rtl:apply:true`)).toBeGreaterThan(0);
    expect(probeCount(app, `${defaults}:apply:true`)).toBe(0);
  });

  test("dragging beyond the end stops at the maximum", async () => {
    const app = await openUnit(unit);
    await app.drag(`id:${defaults}-fade >> role:adjustable`, { x: 200 });
    expect(probeCount(app, `${defaults}:tuning:0.24:0.08:0.2:0:300`)).toBe(1);
  });

  for (const input of ["press", "keyboard"]) {
    test(`Close hides the panel once by ${input}`, async () => {
      const app = await openUnit(unit);
      await play(app, `close-${input}`);
      expect(app.count(`id:${defaults}`)).toBe(0);
      expect(probeCount(app, `${defaults}:open:false`)).toBe(1);
    });
  }

  test("the developer shortcut opens a closed panel and toggles it again without touching persisted tuning", async () => {
    const app = await openUnit(unit, {}, { standalone: "true" });
    expect(app.count(`id:${closed}`)).toBe(0);
    await play(app, "open-shortcut");
    expect(app.count(`id:${closed}`)).toBe(1);
    expect(probeCount(app, `${closed}:open:true`)).toBe(1);
    await app.drag(`id:${closed}-fade >> role:adjustable`, { x: TO_MIDDLE });
    await app.keyboard.press("cmd+alt+m");
    expect(app.count(`id:${closed}`)).toBe(0);
    expect(probeCount(app, `${closed}:open:false`)).toBe(1);
    await play(app, "open-shortcut");
    expect(app.accessibility("label:Popup fade out 150ms")).toMatchObject({ role: "adjustable" });
    expect(probeCount(app, `${closed}:apply:false`)).toBe(1);
    expect(probeCount(app, `${closed}:apply:true`)).toBeGreaterThan(0);
  });
});

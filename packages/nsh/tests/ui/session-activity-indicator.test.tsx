import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { indicatorFixture, sessionActivityIndicatorStates } from "../../src/ui/session-activity-indicator.states";
import interactions from "../../units/session-activity-indicator/interactions.json";
import reactDark from "../../units/session-activity-indicator/react.dark.layout.json";
import reactLight from "../../units/session-activity-indicator/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "session-activity-indicator";
const id = (part: string) => `id:${unit}-${part}`;
const narrow = id("narrow");
const tooltip = id("narrow-tooltip");
const shellLabel = "Command running in the background";
const arabicLabel = "بانتظار مؤقّت أو إضافة";
const marks = {
  running: ["circle", "Session active"],
  workflow: ["flow-chart", "Workflow running"],
  subagent: ["robot-2", "Subagent running in the background"],
  shell: ["terminal", shellLabel],
  image: ["image", "Image generating in the background"],
  "pull-request": ["circle", "Waiting on checks or a review"],
  "extension-wait": ["timer", "Waiting on a timer or an extension"],
  failed: ["error-warning", "Last turn failed"],
  unread: ["checkbox-circle", "Unread updates"],
} as const;

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id: stateId }) => stateId === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown scenario: ${name}`);
  expect(app.count(`id:${interaction.from}`)).toBe(1);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("SessionActivityIndicator", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every resting mark has a React reference and matches its height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, props } of sessionActivityIndicatorStates) {
        expect(react.nodes.find((node: { testID: string }) => node.testID === id)).toBeDefined();
        expect(react.nodes.find((node: { testID: string }) => node.testID === `${id}-frame`)).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expect(app.count(`id:${id}-${"tooltip" in props ? "tooltip" : "spinner"}`)).toBe(0);
      }
      expectReferenceBoxes(app, react);
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
      expect(app.layout(narrow)?.x).toBe(app.layout(id("narrow-frame"))!.x + 6);
      expect(app.layout(id("rtl"))?.x).toBe(app.layout(id("rtl-frame"))!.x + 128 - 6 - 14);
    });
  }

  test("shows each static glyph and accessible label, with running-only classes on active states", async () => {
    const app = await openUnit(unit);
    for (const [state, [glyph, label]] of Object.entries(marks)) {
      expect(app.count(id(`${state}-${glyph}`))).toBe(1);
      expect(app.count(id(`${state}-spinner`))).toBe(0);
      expect(app.accessibility(id(state))?.name).toBe(label);
      expect(app.accessibility(id(state))?.role).not.toBe("button");
    }
    for (const [selector, height, opacity] of [
      [id("subagent-robot-2"), 8, 0.4],
      [id("failed-error-warning"), 12, 1],
      [id("unread-checkbox-circle"), 12, 1],
    ] as const) {
      expect(app.layout(selector)?.height).toBe(height);
      expect(Math.abs((app.viewStyle(selector)?.opacity ?? -1) - opacity)).toBeLessThan(0.001);
    }
  });

  test("the default mark supplies its accessible name as a native title hint", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    expect(app.accessibility(id("shell"))?.name).toBe(shellLabel);
    expect(app.texts()).not.toContain(shellLabel);
    await app.hover(id("shell"));
    await app.waitUntil(() => app.texts().includes(shellLabel));
    expect(app.shows(tooltip)).toBe(false);
  });

  test("one press switches all seven active marks to spinners without changing static end states", async () => {
    const app = await openUnit(unit, { clock: {} });
    await play(app, "animated");
    expect(probeCount(app, "toggle-animation")).toBe(1);
    for (const [state, [glyph, label]] of Object.entries(marks)) {
      const still = state === "failed" || state === "unread";
      expect(app.count(id(`${state}-spinner`))).toBe(still ? 0 : 1);
      expect(app.count(id(`${state}-${glyph}`))).toBe(still ? 1 : 0);
      expect(app.layout(id(`${state}-${still ? glyph : "spinner"}`))?.height).toBe(12);
      expect(app.accessibility(id(state))?.name).toBe(label);
    }
  });

  test("a second press restores the icon on the mounted mark", async () => {
    const app = await openUnit(unit, { clock: {} });
    const layout = app.layout(id("running"));
    await play(app, "animation-restored");
    expect(probeCount(app, "toggle-animation")).toBe(2);
    expect(app.count(id("running-spinner"))).toBe(0);
    expect(app.count(id("running-circle"))).toBe(1);
    expect(app.layout(id("running"))).toEqual(layout);
    expect(app.layout(id("subagent-robot-2"))?.height).toBe(8);
  });

  test("the narrow mark's hover shows its whole label 6 points above it", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    expect(app.shows(tooltip)).toBe(false);
    await play(app, "long-tooltip");
    expect(app.texts()).toContain(shellLabel);
    expect(app.layout(narrow)!.y - (app.layout(tooltip)!.y + app.layout(tooltip)!.height)).toBe(6);
    expect(probeCount(app, `press:${unit}-narrow`)).toBe(0);
  });

  test("Escape dismisses the tooltip while the pointer stays on the mark", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await play(app, "tooltip-escape");
    await app.waitFor(tooltip, { state: "gone" });
    await app.clock?.runFor(300);
    expect(app.shows(tooltip)).toBe(false);
    expect(probeCount(app, `press:${unit}-narrow`)).toBe(0);
  });

  test("pressing the hovered mark dismisses its tooltip and reaches the row once", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.hover(narrow);
    await app.waitFor(tooltip);
    // `app.press` presses the row, the nearest view that hears presses. The mouse button goes down on the mark itself.
    await app.drag(narrow, { x: 0, y: 0 });
    await app.waitFor(tooltip, { state: "gone" });
    expect(probeCount(app, `press:${unit}-narrow`)).toBe(1);
  });

  test("Tab skips the passive marks and Space activates the focused fixture button once", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    expect(app.accessibility(`id:${indicatorFixture.animation}`)).toMatchObject({
      role: "button", name: "Animated running indicators", pressed: "false",
    });
    await play(app, "keyboard-animation");
    expect(app.shows(id("running-spinner"))).toBe(true);
    expect(probeCount(app, "toggle-animation")).toBe(1);
    expect(app.shows(tooltip)).toBe(false);
  });

  test("shows the live Arabic translation in the RTL mark's tooltip and accessible name", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await play(app, "rtl-tooltip");
    expect(probeCount(app, "change-language")).toBe(1);
    expect(app.texts()).toContain(arabicLabel);
    expect(app.accessibility(id("rtl"))?.name).toBe(arabicLabel);
    expect(app.accessibility(`id:${indicatorFixture.translated}`)).toMatchObject({ role: "button", name: "العربية" });
  });

  test("touch waits 600 ms, stays shown while held and closes 1.6 s after release", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.touch([{ id: 1, actions: [{ type: "down", target: narrow }] }]);
    await app.clock?.runFor(500);
    expect(app.shows(tooltip)).toBe(false);
    await app.waitFor(tooltip);
    await app.clock?.runFor(1600);
    expect(app.shows(tooltip)).toBe(true);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    await app.clock?.runFor(1200);
    expect(app.shows(tooltip)).toBe(true);
    await app.waitFor(tooltip, { state: "gone" });
  });

  test("a finger moving off its starting point cancels the pending tooltip", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.touch([{ id: 1, actions: [
      { type: "down", target: narrow, position: { x: 2, y: 7 } },
      { type: "move", position: { x: 14, y: 7 } },
      { type: "pause", duration: 700 },
    ] }]);
    expect(app.shows(tooltip)).toBe(false);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  appStartupOverlayStates, STARTUP_FRAME_HEIGHT, STARTUP_HINT_DELAY, startupTimeline,
} from "../../src/ui/app-startup-overlay.states";
import interactions from "../../units/app-startup-overlay/interactions.json";
import reactDark from "../../units/app-startup-overlay/react.dark.layout.json";
import reactLight from "../../units/app-startup-overlay/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "app-startup-overlay";
const slowHint = "Startup is taking longer than expected…";
const overlay = `id:${startupTimeline.state}`;
const logo = `${overlay}-logo`;
const status = `${overlay}-slow`;
const underlay = `id:${startupTimeline.underlay}`;

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};
type Reference = { nodes: ReferenceNode[] };
const references = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", Reference>;

function expectLayout(app: App, reference: Reference, id: string) {
  const expected = reference.nodes.find((node) => node.testID === id);
  if (!expected) throw new Error(`React did not capture ${id}`);
  const selector = `id:${id}`;
  expect(app.count(selector)).toBe(1);
  expectReactBox({ id, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
    id, height: expected.bounds.height, fill: expected.background,
  });
  if (expected.text) expect(app.accessibility(selector)?.name).toBe(expected.text);
}

function openTimeline(reducedMotion = false) {
  return openUnit(unit, { reducedMotion, clock: {} }, { state: startupTimeline.state });
}

async function replay(app: App, id: string, beforeWait?: () => Promise<void>) {
  const interaction = interactions.find((entry) => entry.id === id);
  if (!interaction) throw new Error(`Missing interaction: ${id}`);
  expect(interaction.from).toBe(startupTimeline.state);
  for (const step of interaction.steps) {
    if (step.key) await app.keyboard.press(step.key);
    else if (step.press) await app.press(`id:${step.press}`);
    else if (step.waitFor) {
      await beforeWait?.();
      await app.waitFor(`id:${step.waitFor}`, { timeout: STARTUP_HINT_DELAY + 1000 });
    }
  }
}

describe("AppStartupOverlay", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`matches React's frames, logos, fills and status text in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme, reducedMotion: true, clock: {} });
      await app.waitFor("id:app-startup-overlay-narrow-slow", { timeout: 15_000 });
      const reference: Reference = references[colorScheme];

      for (const { id, width, slow, props } of appStartupOverlayStates) {
        expectLayout(app, reference, `${id}-frame`);
        expect(app.layout(`id:${id}-frame`)?.width).toBe(width);
        if (props.ready) {
          expect(reference.nodes.some((node) => node.testID === id)).toBe(false);
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expectLayout(app, reference, id);
        expectLayout(app, reference, `${id}-logo`);
        expect(app.layout(`id:${id}`)?.height).toBe(STARTUP_FRAME_HEIGHT);
        if (slow) {
          expectLayout(app, reference, `${id}-slow`);
          const text = reference.nodes.find((node) => node.testID === `${id}-slow`)?.text;
          expect(app.texts()).toContain(text);
        } else {
          expect(app.count(`id:${id}-slow`)).toBe(0);
        }
      }
      const narrow = app.layout("id:app-startup-overlay-narrow-slow");
      const wide = app.layout("id:app-startup-overlay-rtl-slow");
      expect((narrow?.height ?? 0) > (wide?.height ?? 0)).toBe(true);
    }, 25_000);
  }

  test("keeps one labeled logo and shows the polite slow hint after ten seconds", async () => {
    const app = await openTimeline();
    await app.wait(STARTUP_HINT_DELAY - 1);
    expect(app.count(status)).toBe(0);
    expect(app.count(logo)).toBe(1);
    expect(app.accessibility("role:image[OpenChamber logo]")).toMatchObject({ role: "image", name: "OpenChamber logo" });
    await app.wait(1);
    expect(app.texts()).toContain(slowHint);
    expect(app.accessibility(status)).toMatchObject({ role: "text", name: slowHint });
    expect(app.count(logo)).toBe(1);
    await replay(app, "app-startup-overlay-shows-slow-hint");
  });

  test("starting again during the fade clears the hint and waits ten new seconds", async () => {
    const app = await openTimeline();
    const clock = app.clock!;
    clock.pause();
    await clock.runFor(STARTUP_HINT_DELAY);
    expect(app.texts()).toContain(slowHint);
    await app.keyboard.press(startupTimeline.toggleReady);
    expect(app.count(overlay)).toBe(1);
    expect(app.texts()).toContain(slowHint);
    await app.keyboard.press(startupTimeline.toggleReady);
    expect(app.count(status)).toBe(0);
    expect(app.count(logo)).toBe(1);
    await clock.runFor(STARTUP_HINT_DELAY - 1);
    expect(app.count(status)).toBe(0);
    expect(app.count(logo)).toBe(1);
    await clock.runFor(1);
    expect(app.texts()).toContain(slowHint);
  });

  test("finishing in time releases the pointer during the fade and never shows the hint", async () => {
    const app = await openTimeline();
    const clock = app.clock!;
    clock.pause();
    await expect(app.press(underlay)).rejects.toMatchObject({ code: "ERR_NSH_TEST_COVERED" });
    expect(probeCount(app, startupTimeline.underlay)).toBe(0);
    expect(app.accessibility(underlay)).toMatchObject({ role: "button", name: "Continue", disabled: false });
    await clock.runFor(STARTUP_HINT_DELAY - 100);
    await replay(app, "app-startup-overlay-ready-passes-press", async () => {
      expect(probeCount(app, startupTimeline.underlay)).toBe(1);
      expect(app.count(overlay)).toBe(1);
      expect(app.count(status)).toBe(0);
      await clock.runFor(startupTimeline.captureAfterFade + 1);
    });
    await clock.runFor(STARTUP_HINT_DELAY);
    expect(app.count(overlay)).toBe(0);
    expect(app.texts()).not.toContain(slowHint);
    await app.keyboard.press(startupTimeline.toggleReady);
    expect(app.count(overlay)).toBe(0);
  });

  test("reduced motion dismisses the overlay without a fade", async () => {
    const app = await openTimeline(true);
    expect(app.count(overlay)).toBe(1);
    await app.keyboard.press(startupTimeline.toggleReady);
    expect(app.count(overlay)).toBe(0);
  });
});

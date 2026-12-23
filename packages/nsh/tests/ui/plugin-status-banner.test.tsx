import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { BANNER_NAME, pluginStatusBannerStates, UPDATE_ERROR } from "../../src/ui/plugin-status-banner.states";
import interactions from "../../units/plugin-status-banner/interactions.json";
import reactDark from "../../units/plugin-status-banner/react.dark.layout.json";
import reactLight from "../../units/plugin-status-banner/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "plugin-status-banner";
const id = (part: string) => `id:${unit}-${part}`;
const retry = "Erneut versuchen";
const install = "Aktualisieren";
const running = "Wird aktualisiert…";

// The fixture draws only once its language has loaded, after openUnit has measured it, and frames below the viewport
// are left out. Open tall enough for every frame and wait for the last one.
const VIEWPORT_HEIGHT = 2000;

async function openBanner(options: Omit<OpenOptions, "host"> = {}) {
  const app = await openUnit(unit, { height: VIEWPORT_HEIGHT, ...options });
  await app.waitFor(id("unknown-retry"));
  await app.waitFor(id("available-pending-install"));
  return app;
}

async function play(app: App, scenario: string) {
  const interaction = interactions.find((item) => item.id === `${unit}-${scenario}`);
  if (!interaction) throw new Error(`Missing interaction ${scenario}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

const installCount = (app: App, state: string) => probeCount(app, `${unit}-${state}:install:${BANNER_NAME}`);

describe("PluginStatusBanner", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openBanner({ colorScheme: scheme });
      for (const state of pluginStatusBannerStates) {
        for (const testID of [state.id, `${state.id}-load`, `${state.id}-update`]) {
          const selector = `id:${testID}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) {
            expect({ testID, shown: app.count(selector) }).toEqual({ testID, shown: 0 });
            continue;
          }
          expectReactBox({
            testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openBanner();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each control has its translated name, button role and disabled state", async () => {
    const app = await openBanner();
    for (const state of ["unknown", "no-target"]) {
      expect(app.accessibility(id(`${state}-retry`))).toMatchObject({ role: "button", name: retry, disabled: false });
    }
    for (const state of ["available", "available-load-failed", "update-failed", "available-pending"]) {
      expect(app.accessibility(id(`${state}-install`))).toMatchObject({ role: "button", name: install, disabled: false });
    }
    for (const state of ["runtime-updating", "request-running"]) {
      const selector = id(`${state}-install`);
      expect(app.accessibility(selector)).toMatchObject({ role: "button", name: running, disabled: true });
      expect(app.count(id(`${state}-spinner`))).toBe(1);
      await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(installCount(app, state)).toBe(0);
    }
    expect(app.count(id("loaded-local-install"))).toBe(0);
    expect(app.count(id("idle"))).toBe(0);
  });

  test("Retry reads status once and shows the loaded version", async () => {
    const app = await openBanner();
    await play(app, "retried");
    expect(probeCount(app, `${unit}-unknown:retry`)).toBe(1);
    expect(app.count(id("unknown-retry"))).toBe(0);
    expect(app.shows(`${id("unknown-load")} >> text:Geladen · 2.4.0`)).toBe(true);
  });

  test("Tab focuses Retry without activating it", async () => {
    const app = await openBanner();
    await play(app, "retry-focused");
    expect(probeCount(app, `${unit}-unknown:retry`)).toBe(0);
    await app.keyboard.press("enter");
    await app.waitFor(id("unknown-load"));
  });

  test("Enter activates Retry once", async () => {
    const app = await openBanner();
    await play(app, "retried-with-keyboard");
    expect(probeCount(app, `${unit}-unknown:retry`)).toBe(1);
  });

  test("hover highlights Update without activating it", async () => {
    const app = await openBanner();
    const selector = id("available-install");
    const rest = app.viewStyle(selector)?.backgroundColor;
    await play(app, "install-hovered");
    expect(app.viewStyle(selector)?.backgroundColor).not.toBe(rest);
    expect(installCount(app, "available")).toBe(0);
  });

  test("Update passes the package spec once and announces success", async () => {
    const app = await openBanner();
    await play(app, "install-succeeded");
    await app.waitFor(`text:${BANNER_NAME} aktualisiert`);
    expect(installCount(app, "available")).toBe(1);
    expect(app.count(id("available-update"))).toBe(0);
  });

  test("a failed update keeps the error and leaves Update available", async () => {
    const app = await openBanner();
    await play(app, "install-failed");
    await app.waitFor(`text:${BANNER_NAME} konnte nicht aktualisiert werden`);
    expect(installCount(app, "available-load-failed")).toBe(1);
    expect(app.shows(`${id("available-load-failed-update")} >> text:${UPDATE_ERROR}`)).toBe(true);
    expect(app.enabled(id("available-load-failed-install"))).toBe(true);
  });

  test("starting an update disables the control until it finishes", async () => {
    const app = await openBanner();
    await play(app, "install-started");
    const selector = id("available-pending-install");
    expect(app.accessibility(selector)).toMatchObject({ role: "button", name: running, disabled: true });
    await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(installCount(app, "available-pending")).toBe(1);
  });
});

import { describe, expect, test } from "nsh/test";

import { windowsWindowControlsStates } from "../../src/ui/windows-window-controls.states";
import interactions from "../../units/windows-window-controls/interactions.json";
import reactDark from "../../units/windows-window-controls/react.dark.layout.json";
import reactLight from "../../units/windows-window-controls/react.light.layout.json";
import trafficDark from "../../units/windows-window-controls-traffic/react.dark.layout.json";
import trafficLight from "../../units/windows-window-controls-traffic/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "windows-window-controls";
const trafficUnit = `${unit}-traffic`;
const base = `${unit}-base`;
const reference = { light: reactLight, dark: reactDark };
const trafficReference = { light: trafficLight, dark: trafficDark };
const actions = ["minimize", "maximize", "close"] as const;

const english = {
  group: "Window controls",
  minimize: "Minimize window",
  maximize: "Maximize window",
  restore: "Restore window",
  close: "Close window",
};
const arabic = {
  group: "عناصر التحكم في النافذة",
  minimize: "تصغير النافذة",
  maximize: "تكبير النافذة",
  restore: "استعادة النافذة",
  close: "إغلاق النافذة",
};

describe("WindowsWindowControls", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches the React heights and fills in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, props, style } of windowsWindowControlsStates) {
        if (style !== "classic" || !props.visible) continue;
        for (const action of actions) {
          const button = `${id}-${action}`;
          expect(reference[scheme].nodes.some((node: { testID: string | null }) => node.testID === button)).toBe(true);
          expect(app.layout(`id:${button}`)).not.toBeNull();
        }
      }
      expectHeightsAndFills(app, reference[scheme]);
    });

    test(`draws the traffic lights at their fixed sizes and colors in ${scheme}`, async () => {
      const app = await openUnit(trafficUnit, { colorScheme: scheme });
      await app.waitFor(`id:${trafficUnit}`);
      for (const { id } of windowsWindowControlsStates.filter(({ style }) => style === "traffic-lights")) {
        expect(app.layout(`id:${id}`)?.height).toBe(32);
        for (const action of actions) {
          const button = `id:${id}-${action}`;
          expect(app.layout(button)?.height).toBe(32);
          expect(app.layout(`${button}-dot`)?.height).toBe(14);
          expect(app.layout(`${button}-icon`)?.height).toBe(10);
        }
      }
      expect(trafficReference[scheme].nodes.some((node: { testID: string | null }) => node.testID?.endsWith("-close-dot"))).toBe(true);
      expectHeightsAndFills(app, trafficReference[scheme]);
    });

    for (const { id, from, steps } of interactions) {
      test(`${id} in ${scheme}`, async () => {
        const traffic = from === trafficUnit;
        const external = from === "external-maximize";
        const app = await openUnit(traffic ? trafficUnit : unit, { platform: "linux", colorScheme: scheme, clock: {} }, external ? { state: from } : undefined);
        await app.waitFor(`id:${external ? base : from}`);
        if (traffic) {
          for (const action of actions) expect(app.viewStyle(`id:${from}-${action}-icon`)?.effectiveOpacity).toBe(0);
        }
        for (const step of steps) {
          if ("hover" in step) await app.hover(`id:${step.hover}`);
          if ("press" in step) await app.press(`id:${step.press}`);
          if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
        }
        if (traffic) {
          await app.clock?.runFor(75);
          for (const action of actions) expect(app.viewStyle(`id:${from}-${action}-icon`)?.effectiveOpacity).toBe(1);
          await app.hover(`id:${unit}-traffic-left-frame`);
          await app.clock?.runFor(75);
          for (const action of actions) expect(app.viewStyle(`id:${from}-${action}-icon`)?.effectiveOpacity).toBe(0);
        } else if (id === `${unit}-close-hovered`) {
          const closeId = `${base}-close`;
          const close = reference[scheme].nodes.find((node: { testID: string | null }) => node.testID === closeId);
          expectReactBox({ id: closeId, hover: app.viewStyle(`id:${closeId}`)?.backgroundColor ?? null }, {
            id: closeId, hover: close?.states?.hover?.background,
          });
        } else if (external) {
          expect(app.accessibility(`id:${base}-maximize`)?.name).toBe(english.restore);
          expect(probeCount(app, `${base}:maximize`)).toBe(0);
        } else {
          expect(app.accessibility(`id:${base}-maximize`)?.name).toBe(english.restore);
          expect(probeCount(app, `${base}:maximize`)).toBe(1);
          expect(probeCount(app, `${base}:minimize`)).toBe(0);
          expect(probeCount(app, `${base}:close`)).toBe(0);
        }
      });
    }
  }

  test("keeps physical button order in both directions and names every button", async () => {
    const classic = await openUnit(unit);
    const traffic = await openUnit(trafficUnit);
    await traffic.waitFor(`id:${trafficUnit}`);
    for (const { id, style, props } of windowsWindowControlsStates) {
      const app = style === "classic" ? classic : traffic;
      const labels = style === "classic" ? english : arabic;
      if (!props.visible) {
        expect(app.shows(`id:${id}`)).toBe(false);
        for (const action of actions) {
          await expect(app.press(`id:${id}-${action}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
          expect(probeCount(app, `${id}:${action}`)).toBe(0);
        }
        continue;
      }
      expect(app.accessibility(`id:${id}`)?.name).toBe(labels.group);
      const order = props.position === "left" ? (["close", "minimize", "maximize"] as const) : actions;
      let previousX = -Infinity;
      for (const action of order) {
        const selector = `id:${id}-${action}`;
        const label = action === "maximize" && props.isMaximized ? labels.restore : labels[action];
        expect(app.accessibility(selector)).toMatchObject({ role: "button", name: label });
        const x = app.layout(selector)?.x ?? -Infinity;
        expect(x).toBeGreaterThan(previousX);
        previousX = x;
      }
    }
  });

  for (const [fixture, first, labels] of [[unit, base, english], [trafficUnit, trafficUnit, arabic]] as const) {
    test(`each ${fixture} button sends one action and Space restores the window`, async () => {
      const app = await openUnit(fixture, { platform: "linux" });
      await app.waitFor(`id:${first}`);
      await app.keyboard.press("tab");
      await app.keyboard.press("tab");
      await app.keyboard.press("space");
      expect(probeCount(app, `${first}:maximize`)).toBe(1);
      expect(app.accessibility(`id:${first}-maximize`)?.name).toBe(labels.restore);

      for (const action of ["minimize", "close"] as const) {
        await app.press(`id:${first}-${action}`);
        expect(probeCount(app, `${first}:${action}`)).toBe(1);
      }
      await app.press(`id:${first}-maximize`);
      expect(probeCount(app, `${first}:maximize`)).toBe(2);
      expect(app.accessibility(`id:${first}-maximize`)?.name).toBe(labels.maximize);
    });
  }

  test("shows the same text as React and uses the button title for its hover hint", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).not.toContain(english.close);
    await app.hover(`id:${base}-close`);
    await app.waitFor(`text:${english.close}`);
  });
});

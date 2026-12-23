import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { workStatusValueMeterLayouts, workStatusValueMeterPhases } from "../../src/ui/work-status-value-meter.states";
import desktopLtrInitialDark from "../../units/work-status-value-meter/react.dark.layout.json";
import desktopLtrInitialLight from "../../units/work-status-value-meter/react.light.layout.json";
import desktopLtrUpdatedDark from "../../units/work-status-value-meter/react.desktop-ltr-updated.dark.layout.json";
import desktopLtrUpdatedLight from "../../units/work-status-value-meter/react.desktop-ltr-updated.light.layout.json";
import desktopRtlInitialDark from "../../units/work-status-value-meter/react.desktop-rtl-initial.dark.layout.json";
import desktopRtlInitialLight from "../../units/work-status-value-meter/react.desktop-rtl-initial.light.layout.json";
import desktopRtlUpdatedDark from "../../units/work-status-value-meter/react.desktop-rtl-updated.dark.layout.json";
import desktopRtlUpdatedLight from "../../units/work-status-value-meter/react.desktop-rtl-updated.light.layout.json";
import touchLtrInitialDark from "../../units/work-status-value-meter/react.touch-ltr-initial.dark.layout.json";
import touchLtrInitialLight from "../../units/work-status-value-meter/react.touch-ltr-initial.light.layout.json";
import touchLtrUpdatedDark from "../../units/work-status-value-meter/react.touch-ltr-updated.dark.layout.json";
import touchLtrUpdatedLight from "../../units/work-status-value-meter/react.touch-ltr-updated.light.layout.json";
import touchRtlInitialDark from "../../units/work-status-value-meter/react.touch-rtl-initial.dark.layout.json";
import touchRtlInitialLight from "../../units/work-status-value-meter/react.touch-rtl-initial.light.layout.json";
import touchRtlUpdatedDark from "../../units/work-status-value-meter/react.touch-rtl-updated.dark.layout.json";
import touchRtlUpdatedLight from "../../units/work-status-value-meter/react.touch-rtl-updated.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "work-status-value-meter";
const phaseEvent = "work-status-value-meter:phase";
const [initialPhase, updatedPhase] = workStatusValueMeterPhases;
const references = {
  "desktop-ltr": {
    light: [desktopLtrInitialLight, desktopLtrUpdatedLight],
    dark: [desktopLtrInitialDark, desktopLtrUpdatedDark],
  },
  "desktop-rtl": {
    light: [desktopRtlInitialLight, desktopRtlUpdatedLight],
    dark: [desktopRtlInitialDark, desktopRtlUpdatedDark],
  },
  "touch-ltr": {
    light: [touchLtrInitialLight, touchLtrUpdatedLight],
    dark: [touchLtrInitialDark, touchLtrUpdatedDark],
  },
  "touch-rtl": {
    light: [touchRtlInitialLight, touchRtlUpdatedLight],
    dark: [touchRtlInitialDark, touchRtlUpdatedDark],
  },
} as const;

function expectReference(app: App, reference: typeof desktopLtrInitialLight, rtl: boolean) {
  const root = app.layout("id:fixture")!;
  expect({ width: root.width, height: root.height }).toEqual({
    width: reference.root.width,
    height: reference.root.height,
  });
  expectReactBox({ id: "fixture", fill: app.viewStyle("id:fixture")?.backgroundColor ?? null }, { id: "fixture", fill: reference.root.background });

  let nextTextStart = rtl ? reference.root.width - 16 : 16;
  for (const { testID, bounds, text, font, color, background, effectiveOpacity } of reference.nodes) {
    const selector = `id:${testID}`;
    const layout = app.layout(selector);
    const style = app.viewStyle(selector);
    if (testID === "work-status-meter-zero-fill") {
      expect({
        testID,
        visibleWidth: layout?.width ?? 0,
        paintedFill: style?.backgroundColor ?? null,
      }).toEqual({ testID, visibleWidth: bounds.width, paintedFill: null });
      continue;
    }

    if (!layout) throw new Error(`Missing layout for ${testID}`);
    expectReactBox({ testID, fill: style?.backgroundColor ?? null, effectiveOpacity: style?.effectiveOpacity }, {
      testID, fill: background, effectiveOpacity,
    });

    if (text === null) {
      expectReactBox({
        testID,
        x: Math.abs(layout.x - root.x - bounds.x) <= (bounds.x % 1 ? 0.5 : 0),
        y: layout.y - root.y,
        width: Math.abs(layout.width - bounds.width) <= (bounds.width % 1 ? 0.5 : 0),
        height: layout.height,
      }, { testID, x: true, y: bounds.y, width: true, height: bounds.height });
      continue;
    }

    expect(app.texts()).toContain(text);
    const paragraph = app.spanStyle(`text:${text}`);
    expect({
      testID,
      color: paragraph.color,
      size: paragraph.fontSize,
      weight: paragraph.fontWeight,
      lineHeight: paragraph.lineHeight,
    }).toEqual({ testID, color, size: font.size, weight: font.weight, lineHeight: font.lineHeight });
    expect(Math.abs(layout.y - root.y - bounds.y)).toBeLessThanOrEqual(1);
    expectReactBox({ testID, height: layout.height }, { testID, height: bounds.height });

    const left = layout.x - root.x;
    const right = left + layout.width;
    if (testID === "work-status-value-context") {
      expect(rtl ? left : right).toBe(rtl ? 16 : reference.root.width - 16);
    } else {
      expect(rtl ? right : left).toBe(nextTextStart);
      nextTextStart = rtl ? left - 6 : right + 6;
    }
  }
}

for (const { id, direction } of workStatusValueMeterLayouts) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${unit} matches both phases on the same mount (${id}, ${scheme})`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme }, { "work-status-layout": id });
      const [initial, updated] = references[id][scheme];
      expectReference(app, initial, direction === "rtl");

      await app.host.send(phaseEvent, updatedPhase.id);
      await app.waitFor(`text:${updatedPhase.percent.toFixed(1)}%`);
      expect(app.texts()).not.toContain(`${initialPhase.percent.toFixed(1)}%`);
      expectReference(app, updated, direction === "rtl");

      await app.host.send(phaseEvent, initialPhase.id);
      await app.waitFor(`text:${initialPhase.percent.toFixed(1)}%`);
      expect(app.texts()).not.toContain(`${updatedPhase.percent.toFixed(1)}%`);
      expectReference(app, initial, direction === "rtl");
    });
  }
}

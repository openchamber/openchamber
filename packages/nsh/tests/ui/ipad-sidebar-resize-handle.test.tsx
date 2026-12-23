import { describe, expect, test } from "nsh/test";

import { ipadSidebarResizeHandleStates, resizeHandleLabel } from "../../src/ui/ipad-sidebar-resize-handle.states";
import interactions from "../../units/ipad-sidebar-resize-handle/interactions.json";
import reactDark from "../../units/ipad-sidebar-resize-handle/react.dark.layout.json";
import reactLight from "../../units/ipad-sidebar-resize-handle/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "ipad-sidebar-resize-handle";
const base = `${unit}-base`;
const indicator = `id:${base}-indicator`;
const layoutIDs = ipadSidebarResizeHandleStates.flatMap(({ id }) => [`${id}-frame`, id, `${id}-indicator`]);
const labels = {
  left: "تغيير حجم الشريط الجانبي",
  right: "تغيير حجم لوحة مساحة العمل",
};

describe("IpadSidebarResizeHandle", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`frames, handles and indicators have React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of layoutIDs) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      expectHeightsAndFills(app, react, layoutIDs);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toEqual(reactLight.nodes.flatMap((node: { text: string | null }) => node.text ? [node.text] : []));
  });

  test("anchors the 24 point hit area and 3 point indicator on the sidebar's inner edge", async () => {
    const app = await openUnit(unit);
    for (const { id, width, direction, props } of ipadSidebarResizeHandleStates) {
      const frame = app.layout(`id:${id}-frame`);
      const handle = app.layout(`id:${id}`);
      const line = app.layout(`id:${id}-indicator`);
      const atRight = (props.side === "left") === (direction === "ltr");
      expect(handle?.width).toBe(24);
      expect(line?.width).toBe(3);
      expect(handle?.x).toBe((frame?.x ?? 0) + (atRight ? width - 24 : 0));
      expect(line?.x).toBe((frame?.x ?? 0) + (atRight ? width - 3 : 0));
    }
  });

  test("exposes each resize handle with its translated label", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.accessibility(`id:${base}`)?.label === labels.left);
    for (const { id, props, projectName } of ipadSidebarResizeHandleStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "adjustable",
        label: resizeHandleLabel(labels[props.side], projectName),
      });
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      for (const step of steps) {
        if (step.hover) await app.hover(`id:${step.hover}`);
        if (step.key === "Tab") await app.keyboard.press("tab");
        if (step.key === "ArrowRight") await app.keyboard.press("right");
      }
      expect(app.viewStyle(`id:${from}-indicator`)?.backgroundColor ?? null).toBeNull();
      expect(probeCount(app, `${from}:down`)).toBe(0);
    });
  }

  test("captures a drag outside the hit area, shows the line until release, and reports one start and end", async () => {
    const app = await openUnit(unit);
    const activeFill = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${unit}-left-active-indicator`)?.background;
    expect(activeFill).toBeTruthy();

    if (headless(app)) {
      await app.dragAndHold(`id:${base}`, { x: 48 });
      expectReactBox({ id: indicator, fill: app.viewStyle(indicator)?.backgroundColor ?? null }, { id: indicator, fill: activeFill });
      expect(probeCount(app, `${base}:up`)).toBe(0);
      await app.drop();
    } else {
      await app.drag(`id:${base}`, { x: 48 });
    }

    expect(probeCount(app, `${base}:down`)).toBe(1);
    expect(probeCount(app, `${base}:move:48`)).toBe(1);
    expect(probeCount(app, `${base}:up`)).toBe(1);
    expect(probeCount(app, `${base}:cancel`)).toBe(0);
    expect(app.viewStyle(indicator)?.backgroundColor ?? null).toBeNull();
  });

  test("a stationary touch ends once, and a cancelled touch clears the indicator without an up event", async () => {
    const app = await openUnit(unit);
    if (!headless(app)) return;
    const target = `id:${base}`;
    await app.touch([{ id: 1, actions: [{ type: "down", target }, { type: "up" }] }]);
    expect(probeCount(app, `${base}:down`)).toBe(1);
    expect(probeCount(app, `${base}:up`)).toBe(1);
    expect(app.viewStyle(indicator)?.backgroundColor ?? null).toBeNull();

    await app.touch([{ id: 2, actions: [{ type: "down", target }] }]);
    expect(app.viewStyle(indicator)?.backgroundColor).toBeTruthy();
    await app.touch([{ id: 2, actions: [{ type: "cancel" }] }]);
    expect(probeCount(app, `${base}:down`)).toBe(2);
    expect(probeCount(app, `${base}:up`)).toBe(1);
    expect(probeCount(app, `${base}:cancel`)).toBe(1);
    expect(app.viewStyle(indicator)?.backgroundColor ?? null).toBeNull();
  });

  test("the right RTL handle forwards the physical delta without reversing the caller's gesture", async () => {
    const app = await openUnit(unit);
    const id = `${unit}-right-rtl`;
    await app.drag(`id:${id}`, { x: 48 });
    expect(probeCount(app, `${id}:down`)).toBe(1);
    expect(probeCount(app, `${id}:move:48`)).toBe(1);
    expect(probeCount(app, `${id}:up`)).toBe(1);
    expect(app.viewStyle(`id:${id}-indicator`)?.backgroundColor ?? null).toBeNull();
  });
});

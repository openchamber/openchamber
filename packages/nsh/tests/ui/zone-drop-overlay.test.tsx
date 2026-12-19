import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { zoneDropOverlayStates, zoneDropProbe } from "../../src/ui/zone-drop-overlay.states";
import reactDark from "../../units/zone-drop-overlay/react.dark.layout.json";
import reactLight from "../../units/zone-drop-overlay/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = "zone-drop-overlay";
const ZONES = ["left", "right", "bottom"] as const;
const PARTS = ["frame", "scrim", ...ZONES, "chip"].map((part) => `${ID}-${part}`);
const PASS_THROUGH = `${ID}-pass-through`;
const BEHIND = `id:${PASS_THROUGH}-behind`;
const SCRIM = `id:${ID}-scrim`;

type ReferenceNode = {
  testID: string | null;
  background: string | null;
  bounds: { height: number };
  text: string | null;
};

function paintedFill(color: string | null | undefined) {
  if (!color) return null;
  const alpha = color.length === 9 ? Number.parseInt(color.slice(7), 16) : 255;
  return [alpha, ...[1, 3, 5].map((offset) => Math.round(Number.parseInt(color.slice(offset, offset + 2), 16) * alpha / 255))];
}

describe("ZoneDropOverlay", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the scrim, zones and chip have React's height, fill and text, ${scheme}`, async () => {
      const app = await openUnit(ID, { colorScheme: scheme });
      await app.waitUntil(() => app.viewStyle(SCRIM)?.opacity === 1);
      const nodes: readonly ReferenceNode[] = react.nodes;
      expect(nodes.filter((node) => node.text).map((node) => node.text)).toEqual(["Left", "Right", "Bottom", "Files"]);
      for (const id of PARTS) {
        const expected = nodes.find((node) => node.testID === id);
        expect(expected?.bounds.height).toBeGreaterThan(0);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: paintedFill(app.viewStyle(`id:${id}`)?.backgroundColor) }, {
          id, height: expected?.bounds.height, fill: paintedFill(expected?.background),
        });
        if (expected?.text) expect(app.texts()).toContain(expected.text);
      }
    });
  }

  for (const state of zoneDropOverlayStates) {
    test(`${state.id} draws only the visible plates and frames at their supplied positions`, async () => {
      const app = await openUnit(state.id, state.frame);
      expect(app.layout(`id:${state.id}-frame`)).toMatchObject(state.frame);
      if (!state.drag) {
        expect(app.count(`id:${state.id}`)).toBe(0);
        expect(app.count(`id:${state.id}-scrim`)).toBe(0);
        expect(app.count(`id:${state.id}-chip`)).toBe(0);
        return;
      }
      expect(app.layout(`id:${state.id}-scrim`)).toMatchObject(state.frame);
      expect(app.layout(`id:${state.id}-chip`)).toMatchObject({ x: 0, y: 0, height: 28 });
      const nodes: readonly ReferenceNode[] = reactLight.nodes;
      const active = nodes.find((node) => node.testID === `${ID}-left`)?.background;
      const idle = nodes.find((node) => node.testID === `${ID}-right`)?.background;
      const plate = nodes.find((node) => node.testID === `${ID}-chip`)?.background;
      for (const zone of ZONES) {
        for (const [suffix, rect, background] of [
          ["", state.drag.frames[zone], state.hovered === zone ? active : idle],
          ["-plate", state.inContextWindow ? state.drag.targets[zone] : null, plate],
        ] as const) {
          const selector = `id:${state.id}-${zone}${suffix}`;
          if (!rect || rect.width <= 0 || rect.height <= 0) {
            expect(app.count(selector)).toBe(0);
            continue;
          }
          expect(app.layout(selector)).toMatchObject({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
          expect(app.viewStyle(selector)?.backgroundColor).toBe(background);
        }
      }

      if (state.locale === "ar") {
        await app.waitUntil(() => app.texts().includes("الملفات"));
        for (const text of ["اليمين", "اليسار", "الأسفل"]) expect(app.texts()).toContain(text);
      } else {
        expect(app.texts()).toContain(state.labelKey ? "Files" : state.drag.label);
        if (state.inContextWindow) {
          expect(app.texts()).toContain("Center");
          expect(app.texts()).not.toContain("Bottom");
        }
      }
    });
  }

  test("only a built-in fallback or an explicit icon reserves space in the chip", async () => {
    const noIcon = await openUnit(`${ID}-no-icon`);
    const explicit = await openUnit(`${ID}-explicit-icon`);
    const guest = await openUnit(`${ID}-guest-icon`);
    const without = noIcon.layout(`id:${ID}-no-icon-chip`)?.width ?? 0;
    expect(without).toBeGreaterThan(0);
    expect(explicit.layout(`id:${ID}-explicit-icon-chip`)?.width).toBe(without + 20);
    expect(guest.layout(`id:${ID}-guest-icon-chip`)?.width).toBe(without + 20);
  });

  test("the chip follows the pointer 12 points off its position and presses go to the button beneath it", async () => {
    const app = await openUnit(PASS_THROUGH);
    const chip = `id:${PASS_THROUGH}-chip`;
    await app.waitFor(chip);
    await app.hover(BEHIND);
    const { left, top, width, height } = zoneDropProbe.style;
    expect(app.layout(chip)).toMatchObject({ x: left + width / 2 + 12, y: top + height / 2 + 12 });
    expect(probeCount(app, "behind:press")).toBe(0);
    await app.press(BEHIND);
    await app.waitFor(`id:${PASS_THROUGH}-pressed`);
    expect(probeCount(app, "behind:press")).toBe(1);
    expect(app.count(chip)).toBe(1);
  });

  test("the overlay contributes no accessible controls and Tab and Enter reach the enabled button underneath", async () => {
    const app = await openUnit(PASS_THROUGH);
    const chip = `id:${PASS_THROUGH}-chip`;
    await app.waitFor(chip);
    expect(app.accessibility(`id:${PASS_THROUGH}`)).toBeNull();
    expect(app.accessibility()?.children.map(({ role, name, disabled }) => ({ role, name, disabled }))).toEqual([
      { role: "button", name: "Close", disabled: false },
    ]);
    expect(probeCount(app, "behind:focus")).toBe(0);
    await app.keyboard.press("tab");
    expect(probeCount(app, "behind:focus")).toBe(1);
    await app.keyboard.press("enter");
    await app.waitFor(`id:${PASS_THROUGH}-pressed`);
    expect(probeCount(app, "behind:press")).toBe(1);
    expect(app.count(chip)).toBe(1);
  });
});

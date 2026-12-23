import { describe, expect, test } from "nsh/test";

import { addDeviceFallbackOptionStates } from "../../src/ui/add-device-fallback-option.states";
import interactions from "../../units/add-device-fallback-option/interactions.json";
import reactDark from "../../units/add-device-fallback-option/react.dark.layout.json";
import reactLight from "../../units/add-device-fallback-option/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "add-device-fallback-option";
const lanLabel = "السماح أيضًا بالمرحّل المشفّر عند الابتعاد عن المنزل";
const relayLabel = "تفضيل الاتصال المنزلي المباشر عند توفره";

async function openFallbackOption(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(`id:${unit}-lan-off-checkbox`);
  return app;
}

describe("AddDeviceFallbackOption", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights, fills and texts in ${scheme}`, async () => {
      const app = await openFallbackOption(scheme);
      const ids = addDeviceFallbackOptionStates.flatMap(({ id }) => [`${id}-frame`, id, `${id}-checkbox`]);
      expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${unit}-lan-off-checkbox`)).toBe(true);
      expect(react.nodes.some((node: { text?: string | null }) => node.text === lanLabel)).toBe(true);
      expectHeightsAndFills(app, react, ids);
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
      await expectHoverFill(app, react, `${unit}-relay-off-checkbox`);
    });
  }

  test("names and exposes each available checkbox; unavailable transports have no control", async () => {
    const app = await openFallbackOption();
    for (const { id, props: { transport, hasLanUrl, checked } } of addDeviceFallbackOptionStates) {
      if (transport === "local" || (transport === "relay" && !hasLanUrl)) {
        await expect(app.press(`id:${id}-checkbox`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
        expect(probeCount(app, `${id}:on`) + probeCount(app, `${id}:off`)).toBe(0);
        continue;
      }
      expect(app.accessibility(`id:${id}-checkbox`)).toMatchObject({
        role: "checkbox",
        name: transport === "lan" ? lanLabel : relayLabel,
        checked: String(checked),
        disabled: false,
      });
      expect(app.shows(`id:${id}-hint`)).toBe(transport === "lan" && !checked);
    }

    const ltrBox = app.layout(`id:${unit}-lan-off-checkbox`);
    const ltrLabel = app.layout(`id:${unit}-lan-off-label`);
    const rtlBox = app.layout(`id:${unit}-rtl-checkbox`);
    const rtlLabel = app.layout(`id:${unit}-rtl-label`);
    expect(ltrBox?.x ?? Infinity).toBeLessThan(ltrLabel?.x ?? -Infinity);
    expect(rtlBox?.x ?? -Infinity).toBeGreaterThan(rtlLabel?.x ?? Infinity);
  });

  for (const { id, from, steps } of interactions.filter(({ from }) => from !== `${unit}-change-availability`)) {
    test(id, async () => {
      const app = await openFallbackOption();
      const box = `id:${from}-checkbox`;
      const before = app.accessibility(box)?.checked;
      const height = app.layout(`id:${from}-frame`)?.height;

      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) {
          await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
          if (step.key === "Tab") {
            expect(probeCount(app, `${from}:focus`)).toBe(1);
            const hoverFill = reactLight.nodes.find((node: { testID: string }) => node.testID === `${from}-checkbox`)?.states?.hover?.background;
            expect(hoverFill).toBeTruthy();
            expectReactBox({ id: box, hover: app.viewStyle(box)?.backgroundColor ?? null }, { id: box, hover: hoverFill });
          }
          if (step.key === "Enter") {
            expect(app.accessibility(box)?.checked).toBe(before);
            expect(probeCount(app, `${from}:on`) + probeCount(app, `${from}:off`)).toBe(0);
          }
        }
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const pointerOnly = steps.some((step) => "hover" in step);
      const next = pointerOnly ? before : String(before === "false");
      expect(app.accessibility(box)?.checked).toBe(next);
      expect(probeCount(app, `${from}:on`)).toBe(!pointerOnly && next === "true" ? 1 : 0);
      expect(probeCount(app, `${from}:off`)).toBe(!pointerOnly && next === "false" ? 1 : 0);
      expect(app.layout(`id:${from}-frame`)?.height).toBe(height);
      if (from.includes("-lan-")) {
        expect(app.shows(`id:${from}-hint`)).toBe(next === "false");
        if (next === "true") expect(app.accessibility(`id:${from}-hint`)).toBeNull();
      }
      if (steps.some((step) => "key" in step && step.key === "Space")) {
        await app.keyboard.press("space");
        expect(app.accessibility(box)?.checked).toBe(before);
        expect(probeCount(app, `${from}:off`)).toBe(1);
      }
    });
  }

  test("picking up a LAN address reveals the stored relay preference without firing a change", async () => {
    const app = await openUnit(unit, {}, { case: `${unit}-change-availability` });
    const id = `${unit}-relay-only`;
    const toggle = `id:${id}-toggle-lan`;
    const box = `id:${id}-checkbox`;
    await app.waitFor(toggle);
    expect(app.count(box)).toBe(0);
    await app.press(toggle);
    expect(app.accessibility(box)?.checked).toBe("true");
    expect(probeCount(app, `${id}:on`)).toBe(0);
    await app.press(box);
    expect(probeCount(app, `${id}:off`)).toBe(1);
    await app.press(toggle);
    expect(app.count(box)).toBe(0);
    await app.press(toggle);
    expect(app.accessibility(box)?.checked).toBe("false");
    expect(probeCount(app, `${id}:off`)).toBe(1);
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { COLOR_PRESETS } from "@/lib/colorPresets";
import { arabicColorFieldLabels, settingsColorFieldStates, translatedPresets } from "../../src/ui/settings-color-field.states";
import interactions from "../../units/settings-color-field/interactions.json";
import reactDark from "../../units/settings-color-field/react.dark.layout.json";
import reactLight from "../../units/settings-color-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "settings-color-field";
const BASE = `${UNIT}-base`;
const ALWAYS = `${UNIT}-hex-always`;
const CUSTOM = `${UNIT}-custom`;

function selector(id: string, part?: string) {
  return part ? `id:${id}-${part}` : `id:${id}`;
}

describe("SettingsColorField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of settingsColorFieldStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
      }
      for (const node of react.nodes) {
        if (!node.testID?.startsWith(UNIT)) continue;
        const target = selector(node.testID);
        expectReactBox({ id: node.testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names each control, including translated token swatches, and treats a legacy chip as decoration", async () => {
    const app = await openUnit(UNIT);
    for (const { id, direction, props } of settingsColorFieldStates) {
      const rtl = direction === "rtl";
      const empty = rtl ? arabicColorFieldLabels.empty : "No color";
      const custom = rtl ? arabicColorFieldLabels.custom : "Custom color";
      const hex = rtl ? arabicColorFieldLabels.hex : "Color hex code";
      expect(app.accessibility(selector(id, "empty"))).toMatchObject({
        role: "button", name: empty, pressed: String(props.value === ""),
      });
      expect(app.accessibility(selector(id, "custom"))).toMatchObject({
        role: "button", name: custom,
      });
      const labels = props.presets?.map(({ label }) => label) ?? COLOR_PRESETS.map((color) => `Color ${color}`);
      for (const [index, label] of labels.entries()) {
        expect(app.accessibility(selector(id, `preset-${index}`))).toMatchObject({ role: "button", name: label });
      }
      if (app.shows(selector(id, "hex"))) {
        expect(app.accessibility(selector(id, "hex"))).toMatchObject({ name: hex });
        expect(app.value(selector(id, "hex"))).not.toBeNull();
      }
    }
    expect(app.accessibility(selector(`${UNIT}-preset`, "preset-3"))?.pressed).toBe("true");
    expect(app.accessibility(selector(`${UNIT}-rtl`, "preset-0"))?.pressed).toBe("true");
    expect(app.accessibility(selector(CUSTOM, "custom"))?.pressed).toBe("true");
    expect(app.shows(selector(`${UNIT}-legacy`, "legacy"))).toBe(true);
    expect(app.accessibility(selector(`${UNIT}-legacy`, "legacy"))).toBeNull();
    expect(app.shows(selector(`${UNIT}-legacy`, "hex"))).toBe(false);
  });

  test("controls inside a disabled field do not change color or open the picker", async () => {
    const app = await openUnit(UNIT);
    const id = `${UNIT}-disabled`;
    for (const part of ["empty", "preset-0", "custom"]) {
      const target = selector(id, part);
      expect(app.enabled(target)).toBe(false);
      await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(app.enabled(selector(id, "hex"))).toBe(false);
    expect(probeCount(app, `change:${id}`)).toBe(0);
    expect(app.shows(selector(id, "picker"))).toBe(false);
  });

  test("every palette button emits exactly one change, including named presets", async () => {
    const app = await openUnit(UNIT);
    for (const [index, color] of COLOR_PRESETS.entries()) {
      await app.press(selector(BASE, `preset-${index}`));
      expect(probeCount(app, `change:${BASE}`)).toBe(index + 1);
      expect(probeCount(app, `change:${BASE}:${color}`)).toBe(1);
    }
    const rtl = `${UNIT}-rtl`;
    await app.press(selector(rtl, "preset-1"));
    expect(probeCount(app, `change:${rtl}:${translatedPresets[1].value}`)).toBe(1);
    expect(probeCount(app, `change:${rtl}`)).toBe(1);
    await app.press(selector(BASE, "empty"));
    expect(probeCount(app, `change:${BASE}:`)).toBe(1);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(UNIT);
      for (const step of steps) {
        if ("press" in step && step.press) {
          await app.press(selector(step.press));
          if (id.endsWith("picker-dismissed")) {
            await app.waitFor(selector(from, "picker"));
            expect(app.accessibility(selector(from, "picker"))).toMatchObject({ role: "dialog", name: "Custom color" });
          }
        }
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("type" in step && step.type) await app.type(selector(step.type), step.text);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }

      const prefix = `change:${from}`;
      if (id.endsWith("choose-preset") || id.endsWith("keyboard-preset")) {
        expect(probeCount(app, prefix)).toBe(1);
        expect(probeCount(app, `${prefix}:#e5484d`)).toBe(1);
        expect(app.accessibility(selector(from, "preset-0"))?.pressed).toBe("true");
      } else if (id.endsWith("clear")) {
        expect(probeCount(app, prefix)).toBe(1);
        expect(probeCount(app, `${prefix}:`)).toBe(1);
        expect(app.accessibility(selector(from, "empty"))?.pressed).toBe("true");
      } else if (id.endsWith("hex-enter") || id.endsWith("hex-blur")) {
        const value = id.endsWith("enter") ? "#12abcd" : "#2143ab";
        expect(probeCount(app, prefix)).toBe(1);
        expect(probeCount(app, `${prefix}:${value}`)).toBe(1);
        expect(app.value(selector(from, "hex"))).toBe(value);
      } else {
        expect(probeCount(app, prefix)).toBe(0);
        if (id.endsWith("invalid")) expect(app.value(selector(from, "hex"))).toBe("#123");
        if (id.endsWith("picker-dismissed")) await app.waitFor(selector(from, "picker"), { state: "gone" });
      }
    });
  }

  test("an untouched empty hex field is a no-op, but erasing a custom color clears it", async () => {
    const app = await openUnit(UNIT);
    await app.submit(selector(ALWAYS, "hex"));
    expect(probeCount(app, `change:${ALWAYS}`)).toBe(0);
    expect(app.value(selector(CUSTOM, "hex"))).toBe("#123ABC");
    await app.clear(selector(CUSTOM, "hex"));
    await app.submit(selector(CUSTOM, "hex"));
    expect(probeCount(app, `change:${CUSTOM}`)).toBe(1);
    expect(probeCount(app, `change:${CUSTOM}:`)).toBe(1);
    expect(app.shows(selector(CUSTOM, "hex"))).toBe(false);
  });

  test("the custom picker starts at gray and picking a hex color updates the field", async () => {
    const app = await openUnit(UNIT);
    await app.press(selector(BASE, "custom"));
    const field = selector(BASE, "picker-hex");
    await app.waitFor(field);
    expect(app.accessibility(field)).toMatchObject({ name: "Color hex code" });
    expect(app.value(field)?.toLowerCase()).toBe("#808080");
    await app.clear(field);
    await app.type(field, "#2468AC");
    await app.submit(field);
    expect(probeCount(app, `change:${BASE}`)).toBe(1);
    expect(probeCount(app, `change:${BASE}:#2468ac`)).toBe(1);
    await app.keyboard.press("escape");
    expect(app.value(selector(BASE, "hex"))).toBe("#2468ac");
  });

  test("the graphical picker changes the active swatch", async () => {
    const app = await openUnit(UNIT);
    await app.press(selector(CUSTOM, "custom"));
    const area = selector(CUSTOM, "picker-area");
    await app.waitFor(area);
    await app.drag(`${area} >> role:adjustable`, { x: -60, y: -20 });
    expect(probeCount(app, `change:${CUSTOM}`)).toBeGreaterThan(0);
    await app.keyboard.press("escape");
    const field = app.value(selector(CUSTOM, "hex"));
    expect(field).toMatch(/^#[0-9a-f]{6}$/);
    expect(field).not.toBe("#123abc");
  });
});

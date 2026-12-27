import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  settingsAnchorGateStates,
  settingsBadgeStates,
  settingsCheckboxRowStates,
  settingsChipGroupStates,
  settingsControlGroupStates,
  settingsFieldRowStates,
  settingsGroupTitleStates,
  settingsInsetStates,
  settingsNewBadgeStates,
  settingsRadioGroupStates,
  settingsRadioOptionStates,
  settingsSectionStates,
  settingsStackedFieldStates,
  settingsTwoColumnStates,
} from "../../src/ui/settings-section.states";
import reactDark from "../../units/settings-section/react.dark.layout.json";
import reactLight from "../../units/settings-section/react.light.layout.json";
import { infoHintID } from "../helpers/info-hint";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "settings-section";

const states = [
  ...settingsBadgeStates,
  ...settingsNewBadgeStates,
  ...settingsAnchorGateStates,
  ...settingsSectionStates,
  ...settingsTwoColumnStates,
  ...settingsGroupTitleStates,
  ...settingsControlGroupStates,
  ...settingsStackedFieldStates,
  ...settingsFieldRowStates,
  ...settingsInsetStates,
  ...settingsCheckboxRowStates,
  ...settingsRadioOptionStates,
  ...settingsRadioGroupStates,
  ...settingsChipGroupStates,
];

const box = (app: App, id: string) => {
  const layout = app.layout(`id:${infoHintID(id)}`);
  expect({ id, laidOut: layout !== null }).toEqual({ id, laidOut: true });
  return layout!;
};

describe("SettingsSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const frame = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-frame`);
        expect({ id, frame: frame !== undefined }).toEqual({ id, frame: true });
        expectReactBox({ id: `${id}-frame`, height: app.layout(`id:${id}-frame`)?.height }, { id: `${id}-frame`, height: frame!.bounds.height });
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id,
          height: expected.bounds.height,
          fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(states.length / 2);
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith("settings-section-") || node.testID.endsWith("-frame") || node.bounds.height === 0) continue;
        // React's fixture gives this id to the plain label of a row without an accessory.
        if (/-checkbox-.*-accessory$/.test(node.testID) && node.text !== "Beta") continue;
        expect({ id: node.testID, shown: app.count(`id:${infoHintID(node.testID)}`) }).toEqual({ id: node.testID, shown: 1 });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});

describe("new badge and availability", () => {
  test("a new anchor carries the badge, a known one does not", async () => {
    const app = await openUnit(unit);
    expect(app.shows("id:settings-section-checkbox-new-new")).toBe(true);
    expect(app.shows("id:settings-section-section-full-new")).toBe(true);
    expect(app.shows("id:settings-section-field-row-new-new")).toBe(true);
    expect(app.count("id:settings-section-checkbox-known-new")).toBe(0);
    expect(app.count("id:settings-section-field-row-known-new")).toBe(0);
    expect(app.count("id:settings-section-stacked-before-new")).toBe(0);
    expect(app.count("id:settings-section-section-title-new")).toBe(0);
    expect(app.accessibility("id:settings-section-checkbox-new-new")?.name).toBe("new");
  });

  test("an opener announces only controls this device renders, and nothing shows outside Settings", async () => {
    const app = await openUnit(unit);
    expect(app.shows("id:settings-section-new-badge-web")).toBe(true);
    expect(app.count("id:settings-section-new-badge-vscode")).toBe(0);
    expect(app.count("id:settings-section-new-badge-outside")).toBe(0);
    expect(app.count("id:settings-section-new-badge-known")).toBe(0);
  });

  test("a badge appears when a new setting comes into a row that is already shown", async () => {
    const app = await open("./settings-new-badge-app.tsx", {});
    const badges = () => ["direct", "row-new", "known-new", "new-new"].filter((id) => app.count(`id:${id}`) > 0);
    expect(badges()).toEqual(["new-new"]);
    await app.press("id:change");
    expect(badges()).toEqual(["direct", "row-new", "new-new"]);
  });

  test("an anchor gate renders its control only where the anchor is available", async () => {
    const app = await openUnit(unit);
    expect(app.shows("id:settings-section-gate-available")).toBe(true);
    expect(app.count("id:settings-section-gate-unavailable")).toBe(0);
    expect(app.count("id:settings-section-gate-outside")).toBe(0);
  });
});

describe("layout", () => {
  test("a field row puts the label beside the control from 36rem, and above it below that", async () => {
    const app = await openUnit(unit);
    const wideLabel = box(app, "settings-section-field-row-wide-label-column");
    const wideControl = box(app, "settings-section-field-row-wide-control");
    expect(wideLabel.width).toBe(224);
    expect(wideControl.x).toBeGreaterThanOrEqual(wideLabel.x + wideLabel.width + 32);
    const narrowLabel = box(app, "settings-section-field-row-narrow-label-column");
    const narrowControl = box(app, "settings-section-field-row-narrow-control");
    expect(narrowControl.y).toBeGreaterThanOrEqual(narrowLabel.y + narrowLabel.height + 8);
    const rtlLabel = box(app, "settings-section-field-row-rtl-label-column");
    const rtlControl = box(app, "settings-section-field-row-rtl-control");
    expect(rtlLabel.x).toBeGreaterThan(rtlControl.x);
  });

  test("two columns from 48rem, one below", async () => {
    const app = await openUnit(unit);
    expect(box(app, "settings-section-two-column-wide-item-1").y).toBe(box(app, "settings-section-two-column-wide-item-0").y);
    expect(box(app, "settings-section-two-column-wide-item-2").y).toBeGreaterThan(box(app, "settings-section-two-column-wide-item-0").y);
    expect(box(app, "settings-section-two-column-narrow-item-1").y).toBeGreaterThan(box(app, "settings-section-two-column-narrow-item-0").y);
    expect(box(app, "settings-section-two-column-rtl-item-0").x).toBeGreaterThan(box(app, "settings-section-two-column-rtl-item-1").x);
  });

  test("a stacked field's description goes before or after the control", async () => {
    const app = await openUnit(unit);
    expect(box(app, "settings-section-stacked-before-description").y).toBeLessThan(box(app, "settings-section-stacked-before-control").y);
    expect(box(app, "settings-section-stacked-after-description").y).toBeGreaterThan(box(app, "settings-section-stacked-after-control").y);
  });

  test("a section header holds the action at the end and the content below", async () => {
    const app = await openUnit(unit);
    const action = box(app, "settings-section-section-full-action");
    const title = box(app, "settings-section-section-full-title");
    expect(action.x).toBeGreaterThan(title.x);
    expect(box(app, "settings-section-section-full-content").y).toBeGreaterThan(box(app, "settings-section-section-full-header").y);
    const rtlAction = box(app, "settings-section-section-rtl-action");
    const rtlTitle = box(app, "settings-section-section-rtl-title");
    expect(rtlAction.x).toBeLessThan(rtlTitle.x);
    expect(app.count("id:settings-section-section-bare-header")).toBe(0);
    expect(app.shows("id:settings-section-section-action-header")).toBe(true);
  });

  test("a checkbox row with a footer indents the footer as React does", async () => {
    const app = await openUnit(unit);
    const footer = box(app, "settings-section-checkbox-footer-footer-text");
    const react = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "settings-section-checkbox-footer-footer-text");
    expect(footer.x).toBe(react!.bounds.x);
  });
});

describe("headings and accessibility", () => {
  test("a string title is a level 2 heading, group titles are level 3 unless told otherwise", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:settings-section-section-full-title")).toMatchObject({ role: "header", name: "Color mode" });
    expect(app.accessibility("id:settings-section-group-title")).toMatchObject({ role: "header", name: "Behavior" });
    expect(app.accessibility("id:settings-section-group-title-h2")).toMatchObject({ role: "header", name: "Behavior" });
    expect(app.accessibility("id:settings-section-group-title-div")?.role ?? null).not.toBe("header");
  });

  test("rows are toggle buttons and their boxes are named checkboxes and radios", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:settings-section-checkbox-off")).toMatchObject({ role: "button", pressed: "false", disabled: false });
    expect(app.accessibility("id:settings-section-checkbox-on")).toMatchObject({ role: "button", pressed: "true" });
    expect(app.accessibility("id:settings-section-checkbox-off-checkbox")).toMatchObject({ role: "checkbox", name: "Show reasoning", checked: "false" });
    expect(app.accessibility("id:settings-section-radio-selected")).toMatchObject({ role: "button", pressed: "true" });
    expect(app.accessibility("id:settings-section-radio-selected-radio")).toMatchObject({ name: "System", checked: "true" });
    expect(app.accessibility("id:settings-section-radio-group")).toMatchObject({ role: "radiogroup", name: "Color mode" });
    expect(app.accessibility("id:settings-section-chips")).toMatchObject({ role: "group", name: "Density" });
    expect(app.accessibility("id:settings-section-chips-chip-auto")).toMatchObject({ role: "button", name: "Auto", pressed: "true" });
    expect(app.accessibility("id:settings-section-chips-chip-compact")).toMatchObject({ role: "button", pressed: "false" });
  });
});

describe("presses", () => {
  test("a press on a checkbox row reports the next value once and checks the box", async () => {
    const app = await openUnit(unit);
    await app.press("id:settings-section-checkbox-off");
    expect(probeCount(app, "settings-section-checkbox-off:true")).toBe(1);
    expect(probeCount(app, "settings-section-checkbox-off:false")).toBe(0);
    expect(app.accessibility("id:settings-section-checkbox-off")?.pressed).toBe("true");
    expect(app.accessibility("id:settings-section-checkbox-off-checkbox")?.checked).toBe("true");
    await app.press("id:settings-section-checkbox-off");
    expect(probeCount(app, "settings-section-checkbox-off:false")).toBe(1);
  });

  test("a press on the box itself toggles once, not again through the row", async () => {
    const app = await openUnit(unit);
    await app.press("id:settings-section-checkbox-on-checkbox");
    expect(probeCount(app, "settings-section-checkbox-on:false")).toBe(1);
    expect(probeCount(app, "settings-section-checkbox-on:true")).toBe(0);
  });

  test("a row with a footer toggles from its row", async () => {
    const app = await openUnit(unit);
    await app.press("id:settings-section-checkbox-footer-row");
    expect(probeCount(app, "settings-section-checkbox-footer:false")).toBe(1);
  });

  test("a disabled checkbox row takes no press and dims its label", async () => {
    const app = await openUnit(unit);
    for (const id of ["settings-section-checkbox-disabled", "settings-section-checkbox-disabled-on"]) {
      expect(app.accessibility(`id:${id}`)?.disabled).toBe(true);
      await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${id}:true`) + probeCount(app, `${id}:false`)).toBe(0);
      const opacity = app.viewStyle(`id:${id}-label`)?.effectiveOpacity ?? Number.NaN;
      expect(Math.abs(opacity - 0.6)).toBeLessThan(0.001);
    }
    expect(app.viewStyle("id:settings-section-checkbox-off-label")?.effectiveOpacity).toBe(1);
  });

  test("a radio option selects on press, also when it is already selected, and a disabled one is dimmed and inert", async () => {
    const app = await openUnit(unit);
    await app.press("id:settings-section-radio-unselected");
    expect(probeCount(app, "settings-section-radio-unselected:select")).toBe(1);
    expect(app.accessibility("id:settings-section-radio-unselected")?.pressed).toBe("true");
    await app.press("id:settings-section-radio-selected");
    expect(probeCount(app, "settings-section-radio-selected:select")).toBe(1);
    await expect(app.press("id:settings-section-radio-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "settings-section-radio-disabled:select")).toBe(0);
    const opacity = app.viewStyle("id:settings-section-radio-disabled")?.effectiveOpacity ?? Number.NaN;
    expect(Math.abs(opacity - 0.6)).toBeLessThan(0.001);
  });

  test("a pressed radio option keeps the focus, so Space and Return select it again", async () => {
    const app = await openUnit(unit);
    await app.press("id:settings-section-radio-unselected");
    expect(probeCount(app, "settings-section-radio-unselected:select")).toBe(1);
    await app.keyboard.press("space");
    expect(probeCount(app, "settings-section-radio-unselected:select")).toBe(2);
    await app.keyboard.press("return");
    expect(probeCount(app, "settings-section-radio-unselected:select")).toBe(3);
  });

  test("a radio group moves the selection to the pressed option", async () => {
    const app = await openUnit(unit);
    await app.press("id:settings-section-radio-group-light");
    expect(probeCount(app, "settings-section-radio-group:light")).toBe(1);
    expect(app.accessibility("id:settings-section-radio-group-light")?.pressed).toBe("true");
    expect(app.accessibility("id:settings-section-radio-group-system")?.pressed).toBe("false");
  });

  test("a chip press reports its value and becomes the pressed chip", async () => {
    const app = await openUnit(unit);
    await app.press("id:settings-section-chips-chip-roomy");
    expect(probeCount(app, "settings-section-chips:roomy")).toBe(1);
    expect(app.accessibility("id:settings-section-chips-chip-roomy")?.pressed).toBe("true");
    expect(app.accessibility("id:settings-section-chips-chip-auto")?.pressed).toBe("false");
  });

  test("a disabled chip takes no press", async () => {
    const app = await openUnit(unit);
    expect(app.enabled("id:settings-section-chips-tooltips-chip-mobile")).toBe(false);
    await expect(app.press("id:settings-section-chips-tooltips-chip-mobile")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "settings-section-chips-tooltips:mobile")).toBe(0);
  });

  test("an enabled chip shows its tooltip on hover, a disabled one on press", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).not.toContain("Runs in the browser.");
    await app.hover("id:settings-section-chips-tooltips-chip-web");
    await app.waitUntil(() => app.texts().includes("Runs in the browser."));
    expect(app.texts()).not.toContain("Needs the desktop app.");
    await app.press("id:settings-section-chips-tooltips-chip-desktop-trigger");
    await app.waitUntil(() => app.texts().includes("Needs the desktop app."));
    expect(probeCount(app, "settings-section-chips-tooltips:desktop")).toBe(0);
  });

  test("a disabled chip's tooltip closes on Escape", async () => {
    const app = await openUnit(unit);
    await app.press("id:settings-section-chips-tooltips-chip-desktop-trigger");
    await app.waitUntil(() => app.texts().includes("Needs the desktop app."));
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.texts().includes("Needs the desktop app."));
  });

  test("a chip's tooltip opened by the pointer closes on Escape and stays closed", async () => {
    const app = await openUnit(unit);
    await app.hover("id:settings-section-chips-tooltips-chip-web");
    await app.waitUntil(() => app.texts().includes("Runs in the browser."));
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.texts().includes("Runs in the browser."));
  });

  test("a chip's tooltip opened by the keyboard closes on Escape and the chip keeps the focus", async () => {
    const app = await openUnit(unit);
    for (let presses = 0; presses < 80 && !app.texts().includes("Runs in the browser."); presses += 1) await app.keyboard.press("tab");
    expect(app.texts()).toContain("Runs in the browser.");
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.texts().includes("Runs in the browser."));
    await app.keyboard.press("return");
    expect(probeCount(app, "settings-section-chips-tooltips:web")).toBe(1);
  });
});

describe("keyboard", () => {
  for (const part of ["", "-checkbox"]) {
    test(`the pressed ${part ? "checkbox" : "row"} that locks keeps its place for Tab and takes no keys`, async () => {
      const app = await openUnit(unit, { clock: {} }, { interactive: "locking" });
      await app.press(`id:lock${part}`);
      expect(app.accessibility("id:lock")).toMatchObject({ role: "button", pressed: "false", disabled: true });
      await app.keyboard.press("space");
      await app.keyboard.press("return");
      expect(probeCount(app, "lock:true")).toBe(0);
      await app.keyboard.press("tab");
      await app.keyboard.press("return");
      expect(probeCount(app, "lock-after:select")).toBe(1);
    });

    test(`the pressed ${part ? "checkbox" : "row"} has the focus again once it unlocks, so Space turns it back`, async () => {
      const app = await openUnit(unit, { clock: {} }, { interactive: "locking" });
      await app.press(`id:lock${part}`);
      await app.clock?.runFor(1_500);
      await app.keyboard.press("space");
      expect(probeCount(app, "lock:true")).toBe(1);
    });
  }

  test("Tab reaches the row, Return toggles it; the box takes Space on its own; disabled rows are skipped", async () => {
    const app = await openUnit(unit, {}, { interactive: "keyboard" });
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "kb-checkbox:true")).toBe(1);
    await app.keyboard.press("space");
    expect(probeCount(app, "kb-checkbox:false")).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "kb-checkbox:true")).toBe(2);
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "kb-disabled:true")).toBe(0);
    expect(probeCount(app, "kb-radio:select")).toBe(1);
  });

  test("a picked radio row keeps the focus, so Return and Space select it again", async () => {
    const app = await openUnit(unit, {}, { interactive: "keyboard" });
    for (let index = 0; index < 3; index++) await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.accessibility("id:kb-radio")?.pressed).toBe("true");
    await app.keyboard.press("return");
    await app.keyboard.press("space");
    expect(probeCount(app, "kb-radio:select")).toBe(3);
  });

  test("Tab moves through the chips and Return picks one", async () => {
    const app = await openUnit(unit, {}, { interactive: "keyboard" });
    for (let index = 0; index < 5; index++) await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "kb-chips:compact")).toBe(1);
  });

  test("a chip picked from the keyboard keeps the focus, so Tab goes on to the next chip", async () => {
    const app = await openUnit(unit, {}, { interactive: "keyboard" });
    for (let index = 0; index < 5; index++) await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.accessibility("id:kb-chips-chip-compact")?.pressed).toBe("true");
    await app.keyboard.press("space");
    expect(probeCount(app, "kb-chips:compact")).toBe(2);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "kb-chips:auto")).toBe(1);
  });
});

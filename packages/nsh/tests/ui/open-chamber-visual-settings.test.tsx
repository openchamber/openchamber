import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectChoiceKeepsFocus } from "../helpers/chip-focus";
import { visualSettingStates } from "../../src/ui/open-chamber-visual-settings.states";
import reactDark from "../../units/open-chamber-visual-settings/react.dark.layout.json";
import reactLight from "../../units/open-chamber-visual-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("open-chamber-visual-settings");

describe("OpenChamberVisualSettings", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the populated and empty reference sections in ${scheme}`, async () => {
      const app = await openUnit("open-chamber-visual-settings", { colorScheme: scheme });
      for (const { id } of visualSettingStates) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React appearance fixture ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("session activity has an independent section and changes its setting once", async () => {
    const app = await open();
    expect(app.shows("id:visual-activity-session-activity")).toBe(true);
    expect(app.shows("id:visual-activity-language")).toBe(false);
    const toggle = "id:visual-activity-activity-toggle";
    expect(app.accessibility(toggle)).toMatchObject({ role: "button", pressed: "false" });
    expect(app.accessibility(`${toggle}-checkbox`)).toMatchObject({ role: "checkbox", checked: "false" });
    await app.press(toggle);
    expect(app.accessibility(toggle)?.pressed).toBe("true");
    expect(app.accessibility(`${toggle}-checkbox`)?.checked).toBe("true");
    expect(probeCount(app, "activity:true")).toBe(1);
  });

  test("font size resets write the right value and disable the reset at default", async () => {
    const app = await open();
    const reset = "id:visual-density-chat-size-reset";
    expect(app.value("id:visual-density-chat-size-field")).toBe("115");
    expect(app.enabled(reset)).toBe(true);
    await app.press(reset);
    expect(app.value("id:visual-density-chat-size-field")).toBe("100");
    expect(app.accessibility(reset)?.disabled).toBe(true);
    expect(app.enabled("id:visual-density-editor-size-reset")).toBe(false);
  });

  test("custom font fields keep separate names and resetting a picker only clears its own field", async () => {
    const app = await open();
    await app.press("id:visual-custom");
    expect(app.value("id:visual-density-interface-font-custom")).toBe("System UI");
    expect(app.value("id:visual-density-code-font-custom")).toBe("Menlo");
    await app.press("id:visual-density-interface-font-reset");
    expect(app.shows("id:visual-density-interface-font-custom")).toBe(false);
    expect(app.value("id:visual-density-code-font-custom")).toBe("Menlo");
  });

  test("enterprise mode prevents selecting a blocked web font", async () => {
    const app = await open();
    await app.press("id:visual-enterprise");
    expect(app.accessibility("id:visual-density-interface-font-reset")?.disabled).toBe(true);
    await app.press("id:visual-density-interface-font");
    expect(app.enabled("id:visual-density-interface-font-item-inter")).toBe(false);
    await expect(app.press("id:visual-density-interface-font-item-inter")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("time format and week start submit independent preference patches", async () => {
    const app = await open();
    await app.press("id:visual-localized-time-format");
    await app.press("id:visual-localized-time-format-item-24h");
    expect(probeCount(app, 'settings:{"timeFormatPreference":"24h"}')).toBe(1);
    await app.press("id:visual-localized-week-start");
    await app.press("id:visual-localized-week-start-item-monday");
    expect(probeCount(app, 'settings:{"weekStartPreference":"monday"}')).toBe(1);
  });

  test("the install name commits normalized text on Enter and the orientation reset writes system", async () => {
    const app = await open();
    const name = "id:visual-install-pwa-name";
    await app.clear(name);
    await app.type(name, " Preview   Shell ");
    await app.keyboard.press("enter");
    expect(app.value(name)).toBe("Preview Shell");
    expect(probeCount(app, 'settings:{"pwaAppName":"Preview Shell"}')).toBe(1);
    await app.press("id:visual-install-pwa-orientation-reset");
    expect(probeCount(app, 'settings:{"pwaOrientation":"system"}')).toBe(1);
    expect(app.enabled("id:visual-install-pwa-orientation-reset")).toBe(false);
  });

  test("mobile input offset, web install and VS Code scrollbars follow their surface conditions", async () => {
    const app = await open();
    expect(app.shows("id:visual-mobile-input-offset")).toBe(false);
    expect(app.shows("id:visual-install-pwa-name")).toBe(true);
    await app.press("id:visual-mode-pwa");
    expect(app.shows("id:visual-install-pwa-name")).toBe(false);
    expect(app.shows("id:visual-install-pwa-orientation")).toBe(true);
    await app.press("id:visual-mode-mobile");
    expect(app.shows("id:visual-mobile-input-offset")).toBe(true);
    expect(app.shows("id:visual-density-interface-font")).toBe(false);
    await app.press("id:visual-mode-desktop");
    expect(app.shows("id:visual-install-pwa-name")).toBe(false);
    await app.press("id:visual-mode-vscode");
    expect(app.shows("id:visual-theme-scrollbars")).toBe(true);
    expect(app.shows("id:visual-install-pwa-name")).toBe(false);
  });

  test("a saved install name that arrives late does not replace the name being typed", async () => {
    const app = await open();
    const field = "id:visual-install-pwa-name";
    await app.press("id:visual-name-loaded");
    await app.clear(field);
    await app.type(field, "My desk");
    await app.waitFor("text:Name loaded");
    expect(app.value(field)).toBe("My desk");
    await app.keyboard.press("enter");
    expect(app.value(field)).toBe("My desk");
    expect(probeCount(app, 'settings:{"pwaAppName":"My desk"}')).toBe(1);
  });

  test("Space and Enter on a font weight keep the focus on it", async () => {
    const app = await open();
    const chip = (weight: string) => `id:visual-density-font-weight-chip-${weight}`;
    await expectChoiceKeepsFocus(app, { from: chip("regular"), to: chip("balanced"), tabsToTarget: 21 });
  });
});

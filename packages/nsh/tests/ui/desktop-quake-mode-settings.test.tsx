import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { desktopQuakeModeSettingsStates } from "../../src/ui/desktop-quake-mode-settings.states";
import reactDark from "../../units/desktop-quake-mode-settings/react.dark.layout.json";
import reactLight from "../../units/desktop-quake-mode-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...desktopQuakeModeSettingsStates];
const drawnStates = states.filter((state) => state.quake.supported);
const ON = "desktop-quake-mode-settings-on";
const OFF = "desktop-quake-mode-settings-off";
const DEFAULT_SHORTCUT = "desktop-quake-mode-settings-default-shortcut";
const UNASSIGNED = "desktop-quake-mode-settings-unassigned";
const INACTIVE = "desktop-quake-mode-settings-inactive";
const SAVING = "desktop-quake-mode-settings-saving";
const UNSUPPORTED = "desktop-quake-mode-settings-unsupported";
const COMBO = "⌃ + `";

describe("DesktopQuakeModeSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("desktop-quake-mode-settings", { colorScheme: scheme });
      for (const { id } of drawnStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the fixture reaches the states it compares", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    expect(app.layout(`id:${ON}`)?.height).toBeGreaterThan(0);
    expect(app.count(`id:${ON}-combo`)).toBe(1);
    expect(app.count(`id:${ON}-height-select`)).toBe(1);
    expect(app.count(`id:${ON}-enabled`)).toBe(1);
  });

  test("the height trigger shows the nearest option as a percentage, like the list", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    expect(app.count(`id:${ON}-height-select >> text:60%`)).toBe(1);
    expect(app.count(`id:${DEFAULT_SHORTCUT}-height-select >> text:35%`)).toBe(1);
    expect(app.count(`id:${UNASSIGNED}-height-select >> text:100%`)).toBe(1);
  });

  test("the trigger's list offers every height", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    await app.press(`id:${ON}-height-select`);
    expect(app.texts()).toContain("30%");
    expect(app.texts()).toContain("45%");
  });

  test("off shows only the switch, unsupported shows nothing", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    expect(app.shows(`id:${OFF}-enabled`)).toBe(true);
    expect(app.shows(`id:${OFF}-shortcut`)).toBe(false);
    expect(app.shows(`id:${OFF}-height`)).toBe(false);
    expect(app.layout(`id:${UNSUPPORTED}`)?.height ?? 0).toBe(0);
    expect(app.shows(`id:${UNSUPPORTED}-enabled`)).toBe(false);
    expect(app.shows(`id:${UNSUPPORTED}-shortcut`)).toBe(false);
    expect(app.shows(`id:${UNSUPPORTED}-height`)).toBe(false);
  });

  test("the shortcut row shows the combo, Unassigned without one, and warns when it is not registered", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    expect(app.count(`id:${ON}-combo >> text:${COMBO}`)).toBe(1);
    expect(app.count(`id:${UNASSIGNED}-combo >> text:Unassigned`)).toBe(1);
    expect(app.shows(`id:${ON}-inactive`)).toBe(false);
    expect(app.shows(`id:${INACTIVE}-inactive`)).toBe(true);
    expect(app.texts()).toContain("Not registered — another app may be using this shortcut.");
    expect(app.shows(`id:${ON}-reset`)).toBe(true);
    expect(app.shows(`id:${DEFAULT_SHORTCUT}-reset`)).toBe(false);
  });

  test("the switch turns Quake mode on and off once per press", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    await app.press(`id:${OFF}-enabled`);
    expect(probeCount(app, `${OFF}:enabled:true`)).toBe(1);
    await app.press(`id:${ON}-enabled`);
    expect(probeCount(app, `${ON}:enabled:false`)).toBe(1);
    expect(probeCount(app, `${ON}:enabled:true`)).toBe(0);
  });

  test("Reset saves the default shortcut", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    await app.press(`id:${ON}-reset`);
    expect(probeCount(app, `${ON}:shortcut:default`)).toBe(1);
  });

  test("while saving every control is off", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    expect(app.enabled(`id:${SAVING}-edit`)).toBe(false);
    expect(app.enabled(`id:${SAVING}-reset`)).toBe(false);
    expect(app.enabled(`id:${SAVING}-height-select`)).toBe(false);
    await expect(app.press(`id:${SAVING}-edit`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.press(`id:${SAVING}-reset`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.press(`id:${SAVING}-height-select`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${SAVING}:shortcut:default`)).toBe(0);
    expect(probeCount(app, `${SAVING}:height:1`)).toBe(0);
  });

  test("controls are buttons and a combobox named as React names them", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    expect(app.accessibility(`id:${ON}-edit`)).toMatchObject({ role: "button", name: "Edit" });
    expect(app.accessibility(`id:${ON}-reset`)).toMatchObject({ role: "button", name: "Reset" });
    expect(app.accessibility(`id:${ON}-height-select`)).toMatchObject({ role: "combobox", name: "Quake window height" });
    expect(app.accessibility(`id:${SAVING}-height-select`)?.disabled).toBe(true);
  });

  test("Edit opens the recording dialog and Cancel closes it", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    expect(app.accessibility("role:dialog")).toBeNull();
    await app.press(`id:${ON}-edit`);
    expect(app.accessibility("role:dialog")).not.toBeNull();
    expect(probeCount(app, `${ON}:shortcut:default`)).toBe(0);
    await app.press("label:Cancel");
    expect(app.accessibility("role:dialog")).toBeNull();
    expect(probeCount(app, `${ON}:shortcut:default`)).toBe(0);
  });

  test("the height list opens on a press and the chosen row sets the height", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    await app.press(`id:${ON}-height-select`);
    expect(app.accessibility(`id:${ON}-height-select`)?.expanded).toBe(true);
    await app.press(`id:${ON}-height-select-item-1`);
    expect(probeCount(app, `${ON}:height:1`)).toBe(1);
    expect(probeCount(app, `${ON}:height:0.6`)).toBe(0);
  });

  test("Space on the focused switch turns Quake mode on", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, `${OFF}:enabled:true`)).toBe(1);
  });

  test("the keyboard opens the list on the current height, moves past it and chooses with Return", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    await app.press(`id:${ON}-height-select`);
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${ON}:height:1`)).toBe(1);
  });

  test("Escape closes the height list without choosing", async () => {
    const app = await openUnit("desktop-quake-mode-settings");
    await app.press(`id:${ON}-height-select`);
    await app.keyboard.press("escape");
    expect(app.accessibility(`id:${ON}-height-select`)?.expanded).toBe(false);
    expect(probeCount(app, `${ON}:height:1`)).toBe(0);
    expect(probeCount(app, `${ON}:height:0.6`)).toBe(0);
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import type { App } from "nsh/test";

import {
  settingsTargetPickerSettingsMachineMarkStates,
  settingsTargetPickerSettingsMachinePickerStates,
  settingsTargetPickerSettingsNavGroupStates,
} from "../../src/ui/settings-target-picker.states";
import reactDark from "../../units/settings-target-picker/react.dark.layout.json";
import reactLight from "../../units/settings-target-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [
  ...settingsTargetPickerSettingsMachinePickerStates,
  ...settingsTargetPickerSettingsMachineMarkStates,
  ...settingsTargetPickerSettingsNavGroupStates,
];

const REMOTE = "settings-target-picker-picker-remote-picker";
const LOCAL = "settings-target-picker-picker-local-picker";
const BUILD = "a1b2c3d4e5f6";
const STUDIO = "0f1e2d3c4b5a";

const opened = (app: App, picker: string) => app.waitUntil(() => app.count(`id:${picker}-item-local`) > 0, { timeout: 1000 });
const closed = (app: App, picker: string) => app.waitUntil(() => app.count(`id:${picker}-item-local`) === 0, { timeout: 1000 });

describe("SettingsTargetPicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("settings-target-picker", { colorScheme: scheme });
      for (const { id } of states) {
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
    const app = await openUnit("settings-target-picker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the picker names the chosen machine: this computer, a paired machine, or loading while its mark is pending", async () => {
    const app = await openUnit("settings-target-picker");
    expect(app.accessibility(`id:${LOCAL}`)?.role).toBe("button");
    expect(app.accessibility(`id:${LOCAL}`)?.name).toBe("Editing OpenCode settings on This computer. Click to switch machine.");
    expect(app.accessibility(`id:${REMOTE}`)?.name).toContain("Build server in the basement rack next to the router");
    expect(app.accessibility("id:settings-target-picker-picker-pending-picker")?.name).toContain("Loading");
  });

  test("the menu lists this computer first, then the machines, checks the chosen one and disables offline ones", async () => {
    const app = await openUnit("settings-target-picker");
    await app.press(`id:${REMOTE}`);
    await opened(app, REMOTE);
    expect(app.accessibility(`id:${REMOTE}-item-local`)?.role).toBe("menuitemradio");
    expect(app.accessibility(`id:${REMOTE}-item-local`)?.name).toBe("This computer");
    expect(app.accessibility(`id:${REMOTE}-item-local`)?.checked).toBe("false");
    expect(app.accessibility(`id:${REMOTE}-item-${BUILD}`)?.checked).toBe("true");
    expect(app.accessibility(`id:${REMOTE}-item-${STUDIO}`)?.disabled).toBe(true);
    const local = app.layout(`id:${REMOTE}-item-local`);
    const build = app.layout(`id:${REMOTE}-item-${BUILD}`);
    expect((local?.y ?? 0) < (build?.y ?? 0)).toBe(true);
  });

  test("a machine name wider than the menu wraps clear of the check mark, and a short row keeps its height", async () => {
    const app = await openUnit("settings-target-picker");
    await app.press(`id:${REMOTE}`);
    await opened(app, REMOTE);
    expect(app.layout(`id:${REMOTE}-item-${BUILD}`)?.height).toBe(48);
    expect(app.layout(`id:${REMOTE}-item-local`)?.height).toBe(28);
  });

  test("a machine that cannot be reached is marked offline, in the menu's own letter case", async () => {
    const app = await openUnit("settings-target-picker");
    const picker = "settings-target-picker-group-mobile-picker";
    expect(app.texts()).not.toContain("offline");
    await app.press(`id:${picker}`);
    await opened(app, picker);
    expect(app.texts().filter((text) => text.toLowerCase() === "offline")).toEqual(["offline"]);
    expect(app.texts()).not.toContain("STUDIO MAC");
  });

  test("choosing another machine selects it once for the picker's area and closes the menu", async () => {
    const app = await openUnit("settings-target-picker");
    await app.press(`id:${REMOTE}`);
    await opened(app, REMOTE);
    await app.press(`id:${REMOTE}-item-local`);
    expect(probeCount(app, "select:library:local:none")).toBe(1);
    await closed(app, REMOTE);
  });

  test("choosing the machine already chosen selects nothing", async () => {
    const app = await openUnit("settings-target-picker");
    await app.press(`id:${REMOTE}`);
    await opened(app, REMOTE);
    await app.press(`id:${REMOTE}-item-${BUILD}`);
    expect(probeCount(app, `select:library:${BUILD}:none`)).toBe(0);
  });

  test("an offline machine cannot be chosen", async () => {
    const app = await openUnit("settings-target-picker");
    await app.press(`id:${LOCAL}`);
    await opened(app, LOCAL);
    await expect(app.press(`id:${LOCAL}-item-${STUDIO}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `select:opencode:${STUDIO}:none`)).toBe(0);
  });

  test("Escape closes the menu without choosing", async () => {
    const app = await openUnit("settings-target-picker");
    await app.press(`id:${LOCAL}`);
    await opened(app, LOCAL);
    await app.keyboard.press("escape");
    await closed(app, LOCAL);
    expect(app.storage().__probe__ ?? "").not.toContain("select:");
  });

  test("hovering the picker shows its hint", async () => {
    const app = await openUnit("settings-target-picker");
    await app.hover(`id:${LOCAL}`);
    await app.waitUntil(() => app.shows(`id:${LOCAL}-tooltip`), { timeout: 2000 });
    expect(app.texts()).toContain("Editing OpenCode settings on This computer. Click to switch machine.");
  });

  test("a machine mark shows the paired machine's name and nothing for an unknown machine", async () => {
    const app = await openUnit("settings-target-picker");
    expect(app.texts()).toContain("Studio Mac");
    expect(app.count("id:settings-target-picker-mark-unknown-mark")).toBe(0);
  });

  test("a group with a machine area carries the picker; other groups only their title", async () => {
    const app = await openUnit("settings-target-picker");
    expect(app.count("id:settings-target-picker-group-general-picker")).toBe(0);
    expect(app.count("id:settings-target-picker-group-opencode-picker")).toBe(1);
    expect(app.count("id:settings-target-picker-group-content-picker")).toBe(1);
    expect(app.texts()).toContain("OpenChamber");
    expect(app.texts()).toContain("Library");
  });
});

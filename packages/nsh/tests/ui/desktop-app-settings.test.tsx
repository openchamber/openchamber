import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/desktop-app-settings/react.dark.layout.json";
import reactLight from "../../units/desktop-app-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = ["ltr", "rtl"].flatMap((direction) => [`desktop-${direction}-frame`, `desktop-${direction}-section`, `quick-${direction}`]);

describe("DesktopAppSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the sections are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("desktop-app-settings", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("desktop-app-settings");
    expect(app.texts().join("")).toBe(reactLight.nodes.map((node) => node.text ?? "").join(""));
  });

  test("a supported Mac shell lists its rows", async () => {
    const app = await openUnit("desktop-app-settings");
    await app.waitFor("id:desktop-ltr-keep-awake");
    for (const row of ["launch-at-login", "minimize-to-tray", "keep-awake", "dock-badge", "mac-menu-bar"]) {
      expect({ row, shown: app.count(`id:desktop-ltr-${row}`) }).toEqual({ row, shown: 1 });
    }
    expect(app.count("id:desktop-ltr-linux-native-frame")).toBe(0);
  });

  test("choosing when to keep the computer awake writes it once", async () => {
    const app = await openUnit("desktop-app-settings");
    await app.waitFor("id:desktop-ltr-keep-awake");
    await app.press("id:desktop-ltr-keep-awake");
    await app.press(`text:${t("settings.openchamber.desktopNetwork.option.keepAwakePlugged")}`);
    await app.waitUntil(() => probeCount(app, "desktop-keep-awake-set") === 1);
  });

  test("an unassigned mini chat shortcut shows as unassigned without a reset", async () => {
    const app = await openUnit("desktop-app-settings");
    await app.waitFor("id:quick-ltr-mini-chat");
    expect(app.texts()).toContain(t("settings.openchamber.keyboardShortcuts.unassigned"));
    expect(app.count("id:quick-ltr-reset")).toBe(0);
  });
});

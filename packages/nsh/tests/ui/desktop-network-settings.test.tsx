import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { desktopNetworkSettingsStates } from "../../src/ui/desktop-network-settings.states";
import reactDark from "../../units/desktop-network-settings/react.dark.layout.json";
import reactLight from "../../units/desktop-network-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...desktopNetworkSettingsStates];
const BASE = "desktop-network-settings-base";
const PASSWORD = `id:${BASE}-password >> label:Desktop UI password`;

const ready = async () => {
  const app = await openUnit("desktop-network-settings");
  await app.waitFor(`id:${BASE}-lan-url`);
  return app;
};

describe("DesktopNetworkSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("desktop-network-settings", { colorScheme: scheme });
      await app.waitFor(`id:${BASE}-lan-url`);
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await ready();
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("saved LAN access with a password shows the address to open now, and nothing waits for a restart", async () => {
    const app = await ready();
    expect(app.texts().join("")).toContain("Open from another device: http://192.168.1.20:4096");
    expect(app.accessibility(`id:${BASE}-lan-access`)?.pressed).toBe("true");
    expect(app.enabled(`id:${BASE}-save`)).toBe(false);
    await expect(app.press(`id:${BASE}-save`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.shows(`id:${BASE}-password-required`)).toBe(false);
  });

  test("turning LAN access off hides the address and lets the change be saved", async () => {
    const app = await ready();
    await app.press(`id:${BASE}-lan-access`);
    expect(app.accessibility(`id:${BASE}-lan-access`)?.pressed).toBe("false");
    expect(app.shows(`id:${BASE}-lan-url`)).toBe(false);
    expect(app.enabled(`id:${BASE}-save`)).toBe(true);
    await app.press(`id:${BASE}-save`);
    expect(probeCount(app, `${BASE}:save:lan=false`)).toBe(1);
    await app.waitUntil(() => probeCount(app, `${BASE}:restart`) === 1);
    expect(app.accessibility(`id:${BASE}-save`)?.name).toBe("Saving...");
    expect(app.enabled(`id:${BASE}-save`)).toBe(false);
  });

  test("removing the password turns LAN access off; turning it back on asks for a password and blocks saving", async () => {
    const app = await ready();
    await app.press(`id:${BASE}-remove-password`);
    expect(app.shows(`id:${BASE}-remove-password`)).toBe(false);
    expect(app.accessibility(`id:${BASE}-lan-access`)?.pressed).toBe("false");
    expect(app.enabled(`id:${BASE}-save`)).toBe(true);
    await app.press(`id:${BASE}-lan-access`);
    await app.waitFor(`id:${BASE}-password-required`);
    expect(app.texts()).toContain("LAN access requires a Desktop UI Password. Until one is set, the desktop app starts local-only.");
    expect(app.enabled(`id:${BASE}-save`)).toBe(false);
    await app.type(PASSWORD, "fixture-password");
    expect(app.shows(`id:${BASE}-password-required`)).toBe(false);
    expect(app.enabled(`id:${BASE}-save`)).toBe(true);
    await app.press(`id:${BASE}-save`);
    expect(probeCount(app, `${BASE}:save:passwordMatchesFixture=true`)).toBe(1);
  });

  test("a new password replaces the saved one", async () => {
    const app = await ready();
    await app.type(PASSWORD, "  fixture-password  ");
    await app.press(`id:${BASE}-save`);
    expect(probeCount(app, `${BASE}:save:passwordMatchesFixture=true`)).toBe(1);
    await app.waitUntil(() => app.value(PASSWORD) === "");
  });

  test("Tab from the password input and Space can turn LAN access off", async () => {
    const app = await openUnit("desktop-network-settings", {}, { case: "desktop-network-settings-missing-password" });
    await app.waitFor(`id:${BASE}-password-required`);
    await app.type(PASSWORD, " ");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.accessibility(`id:${BASE}-lan-access`)?.pressed).toBe("false");
    expect(app.enabled(`id:${BASE}-save`)).toBe(true);
  });

  test("enterprise policy leaves LAN unchecked and disables the control", async () => {
    const app = await openUnit("desktop-network-settings", {}, { case: "desktop-network-settings-enterprise" });
    await app.waitFor(`id:${BASE}-enterprise-blocked`);
    expect(app.accessibility(`id:${BASE}-lan-access`)).toMatchObject({ role: "button", pressed: "false", disabled: true });
    expect(app.count(`id:${BASE}-lan-url`)).toBe(0);
  });

  test("saved LAN access without a password requires one and never shows an address", async () => {
    const app = await openUnit("desktop-network-settings", {}, { case: "desktop-network-settings-missing-password" });
    await app.waitFor(`id:${BASE}-password-required`);
    expect(app.enabled(`id:${BASE}-save`)).toBe(false);
    expect(app.count(`id:${BASE}-lan-url`)).toBe(0);
  });

  test("a failed settings read shows an error and has nothing to save", async () => {
    const app = await openUnit("desktop-network-settings", {}, { case: "desktop-network-settings-load-failed" });
    await app.waitFor(`id:${BASE}-error`);
    expect(app.enabled(`id:${BASE}-save`)).toBe(false);
    expect(app.count(`id:${BASE}-lan-url`)).toBe(0);
  });

  test("every control is named", async () => {
    const app = await ready();
    expect(app.accessibility(`id:${BASE}-lan-access`)).toMatchObject({ role: "button", pressed: "true" });
    expect(app.accessibility(`id:${BASE}-lan-access`)?.name).toMatch(/^Let other devices on your local network open this app /);
    expect(app.accessibility(`id:${BASE}-lan-access-checkbox`)).toMatchObject({ role: "checkbox", name: "Allow LAN access to desktop sidecar" });
    expect(app.accessibility(`id:${BASE}-remove-password`)).toMatchObject({ role: "button", name: "Remove password" });
    expect(app.accessibility(`id:${BASE}-save`)).toMatchObject({ role: "button", name: "Save + restart" });
  });
});

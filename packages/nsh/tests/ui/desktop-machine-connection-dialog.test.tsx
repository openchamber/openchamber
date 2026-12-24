import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/desktop-machine-connection-dialog/react.dark.layout.json";
import reactLight from "../../units/desktop-machine-connection-dialog/react.light.layout.json";
import { t } from "../../src/lib/i18n";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const PAIRING = "desktop-machine-connection-dialog-pairing";
const open = (state: string, scheme: "light" | "dark" = "light") => openUnit("desktop-machine-connection-dialog", { colorScheme: scheme }, { state });

describe("DesktopMachineConnectionDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await open(PAIRING, scheme);
      let compared = 0;
      for (const id of [PAIRING, `${PAIRING}-methods`, `${PAIRING}-panel-pairing`, `${PAIRING}-methods-pairing`, `${PAIRING}-methods-address`, `${PAIRING}-methods-ssh`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(1);
    });
  }

  test("shows React's texts", async () => {
    const app = await open(PAIRING);
    expectReactTexts(app, reactLight.nodes, ["Close", t("settings.machines.description")]);
  });

  test("shows the chosen method's help and form", async () => {
    const app = await open("desktop-machine-connection-dialog-address");
    expect(app.shows("id:desktop-machine-connection-dialog-address-form-address")).toBe(true);
  });

  test("Escape closes it unless an import runs", async () => {
    const app = await open(PAIRING);
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, "close") === 1, { timeout: 1000 });
  });

  test("choosing another method selects it once, and choosing the shown one does nothing", async () => {
    const app = await open(PAIRING);
    await app.press(`id:${PAIRING}-methods-pairing`);
    expect(probeCount(app, "select:pairing")).toBe(0);
    await app.press(`id:${PAIRING}-methods-ssh`);
    expect(probeCount(app, "select:ssh")).toBe(1);
    await app.waitUntil(() => app.texts().includes(t("settings.machines.add.desktop.ssh")));
    expect(app.accessibility(`id:${PAIRING}-methods-ssh`)?.pressed).toBe("true");
  });

  test("each method shows its own help", async () => {
    const pairing = await open(PAIRING);
    expect(pairing.texts()).toContain(t("settings.machines.devices.pairingHelp"));
    const address = await open("desktop-machine-connection-dialog-address");
    expect(address.texts()).toContain(t("settings.machines.add.desktop.address"));
    const ssh = await open("desktop-machine-connection-dialog-ssh");
    expect(ssh.texts()).toContain(t("settings.machines.add.desktop.ssh"));
  });

  test("while importing, Escape keeps it open and the methods are held", async () => {
    const app = await open("desktop-machine-connection-dialog-importing");
    await app.keyboard.press("escape");
    expect(probeCount(app, "close")).toBe(0);
    expect(app.shows("id:desktop-machine-connection-dialog-importing")).toBe(true);
    expect(app.enabled("id:desktop-machine-connection-dialog-importing-methods-address")).toBe(false);
  });

  test("while saving, the methods are held", async () => {
    const app = await open("desktop-machine-connection-dialog-ssh-saving");
    expect(app.enabled("id:desktop-machine-connection-dialog-ssh-saving-methods-pairing")).toBe(false);
    expect(app.shows("id:desktop-machine-connection-dialog-ssh-saving-form-ssh")).toBe(true);
  });

  test("the dialog is titled and the method group is named", async () => {
    const app = await open(PAIRING);
    expect(app.texts()).toContain(t("settings.machines.add.title"));
    expect(JSON.stringify(app.accessibility(`id:${PAIRING}-methods`))).toContain(t("settings.machines.add.method"));
  });
});

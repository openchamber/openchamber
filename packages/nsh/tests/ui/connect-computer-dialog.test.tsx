import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { CONNECT_COMPUTER_ID } from "../../src/ui/connect-computer-dialog.states";
import reactDark from "../../units/connect-computer-dialog/react.dark.layout.json";
import reactLight from "../../units/connect-computer-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ID = CONNECT_COMPUTER_ID;
const part = (name: string) => `id:${ID}-${name}`;
const open = (state = "computer", params: Record<string, string> = {}) =>
  openUnit("connect-computer-dialog", {}, { state: `connect-computer-dialog-${state}`, ...params });
const probes = (app: Awaited<ReturnType<typeof open>>) => app.storage().__probe__ ?? "";

describe("ConnectComputerDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state has React's heights and fills, ${scheme}`, async () => {
      const app = await openUnit("connect-computer-dialog", { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || node.testID === "fixture") continue;
        // The test host does not list the phone's hidden panel, and the empty status has a line's height without making the dialog taller.
        if (["phone-name", "transport", "error"].some((name) => part(name) === `id:${node.testID}`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: node.testID === part("computer-name").slice(3) ? null : app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          // React's id is on the wrapper of this field, whose own fill has no id.
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("connect-computer-dialog");
    expectReactTexts(app, reactLight.nodes);
  });

  test("the dialog is titled Connect a computer and describes the steps to screen readers", async () => {
    const app = await open();
    expect(app.texts()).toContain(t("settings.machines.devices.connectComputer"));
    expect(app.accessibility("role:dialog")?.description).toBe(t("settings.machines.devices.computerDirections"));
    expect(app.count(part("description"))).toBe(0);
  });

  test("a computer link is created once over the relay with the typed name, then shown with copy and done", async () => {
    const app = await open();
    await app.type(`${part("computer-name")} >> label:${t("settings.machines.devices.computerName")}`, "Studio Mac");
    await app.press(part("create"));
    await app.waitUntil(() => app.shows(part("link")));
    expect(probes(app)).toContain("create:hub:Studio Mac:");
    expect(probeCount(app, "created:pair-1")).toBe(1);
    expect(app.count(part("qr"))).toBe(0);
    expect(app.texts().some((text) => text.endsWith("&computer=1"))).toBe(true);
    await app.press(part("done"));
    expect(probeCount(app, "close")).toBe(1);
  });

  test("a phone pairing shows a QR code and the scan hint", async () => {
    const app = await open("phone");
    expect(app.accessibility(part("create"))?.label).toBe(t("settings.remoteInstances.clientAuth.addDevice.create"));
    await app.press(part("create"));
    await app.waitUntil(() => app.shows(part("qr")));
    expect(probes(app)).toContain("create:mobile,desktop:");
    expect(app.accessibility(part("qr"))?.label).toBe(t("settings.remoteInstances.clientAuth.qrAlt"));
    expect(app.texts()).toContain(t("settings.remoteInstances.clientAuth.qrScanHint"));
  });

  test("a failed pairing shows the error and keeps the form", async () => {
    const app = await open("computer", { create: "fail" });
    await app.press(part("create"));
    await app.waitUntil(() => app.texts().includes("The server refused the pairing"));
    expect(app.shows(part("form"))).toBe(true);
  });

  test("without a LAN address the LAN transport is off and the phone cannot pair without a relay", async () => {
    const app = await open("phone-no-lan");
    expect(app.texts()).toContain(t("settings.remoteInstances.clientAuth.addDevice.transport.localHint"));
    expect(app.accessibility(part("create"))?.disabled).toBe(false);
  });

  test("a computer link needs an address other computers can reach, or the relay", async () => {
    const app = await open("computer-no-address");
    await app.press(part("create"));
    await app.waitUntil(() => app.texts().includes(t("settings.remoteInstances.clientAuth.addDevice.hubNeedsAddress")));
    expect(probes(app)).not.toContain("create:");
    expect(app.shows(part("form"))).toBe(true);
  });

  test("Escape closes the dialog once", async () => {
    const app = await open();
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, "close") === 1);
  });

  test("the transport chips are a named group, and the computer choice a named group of its own", async () => {
    const app = await open("phone");
    expect(app.accessibility(part("transport"))?.name).toBe(t("settings.remoteInstances.clientAuth.addDevice.transportLabel"));
    expect(app.accessibility(part("kind"))?.name).toBe(t("settings.machines.devices.connectComputer"));
  });

  test("while the transports load nothing can be created", async () => {
    const app = await open("loading");
    expect(app.accessibility(part("create"))?.disabled).toBe(true);
  });

  test("without remote machines it is a phone dialog without the computer choice", async () => {
    const app = await open("phone-only");
    expect(app.texts()).toContain(t("settings.machines.devices.connectPhoneAction"));
    expect(app.count(part("kind"))).toBe(0);
    expect(app.shows(part("description"))).toBe(true);
  });
});

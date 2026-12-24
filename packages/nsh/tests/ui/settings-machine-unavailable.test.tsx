import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { availableCheckout, settingsMachineUnavailableStates } from "../../src/ui/settings-machine-unavailable.states";
import reactDark from "../../units/settings-machine-unavailable/react.dark.layout.json";
import reactLight from "../../units/settings-machine-unavailable/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "settings-machine-unavailable";
const open = (state: string) => openUnit(unit, {}, { state });

describe("SettingsMachineUnavailable", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the real offline icon and actions in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const expected = ["machine-offline", "machine-offline-icon", "machine-offline-retry", "machine-offline-local"];
      expectReferenceBoxes(app, {
        nodes: expected.map((id) => {
          const node = react.nodes.find((entry: { testID: string }) => entry.testID === id);
          if (!node) throw new Error(`Missing React layout for ${id}`);
          return node;
        }),
      });
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("all fixtures draw retry, and only a remote target offers the local action", async () => {
    for (const { id, props, checkout } of settingsMachineUnavailableStates) {
      const app = await open(id);
      expect(app.count(`id:${id}-content-title`)).toBe(1);
      expect(app.count(`id:${id}-retry`)).toBe(1);
      expect(app.count(`id:${id}-local`)).toBe(props.machine ? 1 : 0);
      expect(app.count(`id:${id}-project`)).toBe(checkout ? 1 : 0);
    }
  });

  test("usage has its own update and access copy, while failure uses the shared copy", async () => {
    const machine = "Build computer";
    const outdated = await open("machine-usage-outdated");
    expect(outdated.texts()).toContain(t("settings.machineUnavailable.outdated.usageDescription", { machine }));
    const forbidden = await open("machine-usage-forbidden");
    expect(forbidden.texts()).toContain(t("settings.machineUnavailable.forbidden.usageDescription", { machine }));
    const failed = await open("machine-usage-failed");
    expect(failed.texts()).toContain(t("settings.machineUnavailable.failed.description", { machine }));
  });

  test("Tab reaches the named buttons in order and each keyboard activation runs once", async () => {
    const app = await open("machine-usage-forbidden");
    const retry = "id:machine-usage-forbidden-retry";
    const local = "id:machine-usage-forbidden-local";
    expect(app.accessibility(retry)).toMatchObject({ role: "button", name: t("settings.machineUnavailable.retry"), disabled: false });
    expect(app.accessibility(local)).toMatchObject({ role: "button", name: t("settings.machineUnavailable.useThisComputer"), disabled: false });
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, "machine-usage-forbidden:retry") === 1);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.waitUntil(() => probeCount(app, "usage:null:null") === 1);
    expect(probeCount(app, "machine-usage-forbidden:retry")).toBe(1);
  });

  test("the local checkout gets the local title and choosing another project sends the checkout path", async () => {
    const app = await open("machine-local-checkout");
    expect(app.texts()).toContain(t("settings.machineUnavailable.checkout.titleLocal"));
    expect(app.accessibility("id:machine-local-checkout-project")).toMatchObject({
      role: "combobox", name: t("settings.shared.projectSelector.switchProjectAria"), expanded: false, disabled: false,
    });
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.waitFor(`role:option[${availableCheckout.label}]`);
    await app.press(`role:option[${availableCheckout.label}]`);
    await app.waitUntil(() => probeCount(app, `opencode:null:${availableCheckout.path}`) === 1);
    await app.waitFor(`role:option[${availableCheckout.label}]`, { state: "gone" });
    expect(app.accessibility("id:machine-local-checkout-project")?.expanded).toBe(false);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, "machine-local-checkout:retry") === 1);
  });
});

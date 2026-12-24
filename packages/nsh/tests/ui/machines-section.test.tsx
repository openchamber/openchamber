import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { t } from "../../src/lib/i18n";
import { machine, machineFailure } from "../../src/ui/machines-section.states";
import reactDark from "../../units/machines-section/react.dark.layout.json";
import reactLight from "../../units/machines-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const open = (state: string) => openUnit("machines-section", {}, { state: `machines-section-${state}` });
const part = (state: string, id: string) => `id:machines-section-${state}-${id}`;

describe("MachinesSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the base fixture matches React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("machines-section", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === "machines-section-base");
      expect(expected).toBeDefined();
      if (!expected) return;
      expectReactBox({ id: expected?.testID, height: app.layout("id:machines-section-base")?.height }, { id: expected?.testID, height: expected.bounds.height });
      expectReactBox({ id: "machines-section-base", fill: app.viewStyle("id:machines-section-base")?.backgroundColor ?? null }, {
        id: "machines-section-base", fill: expected.background,
      });
      expectReactTexts(app, react.nodes);
    });
  }

  test("unknown policy hides all sections; disabled remote machines leave the policy message", async () => {
    const unknown = await open("policy-unknown");
    expect(unknown.texts()).not.toContain(t("settings.machines.others.title"));
    const off = await open("policy-off");
    expect(off.texts()).toContain(t("settings.machines.policyOff"));
    expect(off.texts()).not.toContain(t("settings.machines.thisComputer"));
    expect(off.count(part("policy-off", "access"))).toBe(0);
  });

  test("the account hub switch saves the new value and refreshes once", async () => {
    const app = await open("base");
    const selector = `role:checkbox[${t("settings.machines.accountHubs.label")}]`;
    expect(app.accessibility(selector)?.checked).toBe("true");
    await app.press(selector);
    expect(app.accessibility(selector)?.checked).toBe("false");
    expect(probeCount(app, "access:false")).toBe(1);
    expect(probeCount(app, "access-changed")).toBe(1);
  });

  test("the local inclusion switch saves its unchecked value", async () => {
    const app = await open("base");
    const selector = `role:checkbox[${t("settings.machines.auto")}]`;
    await app.press(selector);
    expect(app.accessibility(selector)?.checked).toBe("false");
    expect(probeCount(app, "auto:false")).toBe(1);
  });

  test("loading disables local controls; a failed machine list exposes its diagnostic", async () => {
    const loading = await open("loading");
    expect(loading.texts()).toContain(t("settings.machines.loading"));
    expect(loading.count(part("loading", "access"))).toBe(0);
    expect(loading.accessibility(`role:checkbox[${t("settings.machines.auto")}]`)?.disabled).toBe(true);
    const error = await open("error");
    expect(error.texts()).toContain(t("settings.machines.error.ssh_failed"));
    expect(error.texts()).toContain(machineFailure);
    expect(error.texts()).toContain(t("settings.machines.slots.loadFailed"));
  });

  test("account-only and pending computers appear without a directly paired machine", async () => {
    const app = await open("account-rows");
    expect(app.shows(part("account-rows", "others-account-listed"))).toBe(true);
    expect(app.shows(part("account-rows", "others-pending-pending"))).toBe(true);
    expect(app.count(part("account-rows", "others-row-desk"))).toBe(0);
    const desktop = await open("rows");
    expect(desktop.count(part("rows", "others-row-desk"))).toBe(1);
    expect(desktop.texts()).toContain(machine.name);
  });

  test("Add opens the dialog and Escape closes it", async () => {
    const app = await open("base");
    const add = part("base", "others-add");
    expect(app.accessibility(add)?.role).toBe("button");
    expect(app.accessibility(add)?.name).toBe(t("settings.machines.add.short"));
    await app.press(add);
    expect(probeCount(app, "add")).toBe(1);
    expect(app.count("role:dialog")).toBe(1);
    await app.keyboard.press("escape");
    expect(app.count("role:dialog")).toBe(0);
  });
});

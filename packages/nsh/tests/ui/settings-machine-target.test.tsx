import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { targetCheckout, targetMachine, targetMachineName, targetRoot } from "../../src/ui/settings-machine-target.states";
import reactDark from "../../units/settings-machine-target/react.dark.layout.json";
import reactLight from "../../units/settings-machine-target/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "settings-machine-target";
const open = (branch: string) => openUnit(unit, {}, { state: `${unit}-${branch}` });

describe("SettingsMachineTarget", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`local settings match React in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of [`${unit}-local`, `${unit}-local-contents`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
      }
      expect(app.texts()).toContain("Global");
    });
  }

  test("checkout settings use the checkout and locked machine settings use the machine root", async () => {
    const checkout = await open("remote");
    expect(checkout.texts()).toContain(targetCheckout);
    expect(checkout.texts()).not.toContain(targetMachineName);
    const machine = await open("remote-locked");
    expect(machine.texts()).toContain(targetRoot);
    expect(machine.texts()).toContain(targetMachineName);
  });

  test("checking a machine or loading its support keeps settings unmounted", async () => {
    for (const branch of ["pending", "checking", "reading-support"]) {
      const app = await open(branch);
      expect(app.count(`id:${unit}-${branch}-contents`)).toBe(0);
      expect(app.count(`id:${unit}-${branch}-unavailable`)).toBe(0);
    }
  });

  test("a known failure explains why the selected settings are unavailable", async () => {
    const messages = [
      ["offline", "Build machine is offline"],
      ["update", "Build machine needs an update"],
      ["refused", "Build machine doesn't accept this computer"],
      ["local-missing-checkout", "This project isn't on this computer anymore"],
      ["unknown-projects", "Couldn't load settings from Build machine"],
      ["failed", "Couldn't load settings from Build machine"],
      ["forbidden", "Build machine doesn't accept this computer"],
    ] as const;
    for (const [branch, message] of messages) {
      const app = await open(branch);
      await app.waitFor(`id:${unit}-${branch}-unavailable`);
      expect(app.texts()).toContain(message);
      expect(app.count(`id:${unit}-${branch}-contents`)).toBe(0);
    }
  });

  test("Retry rechecks both the selected machine and its settings support", async () => {
    const app = await open("offline");
    const id = `${unit}-offline`;
    const button = `id:${id}-unavailable-retry`;
    expect(app.accessibility(button)).toMatchObject({ name: "Try again", role: "button", disabled: false });
    await app.press(button);
    await app.waitUntil(() => probeCount(app, `${id}:refresh`) === 1);
    expect(probeCount(app, `${id}:retry:${targetMachine}`)).toBe(1);
    expect(probeCount(app, `${id}:support`)).toBe(1);
  });

  test("Use this computer switches the selected area to local settings", async () => {
    const app = await open("offline");
    const id = `${unit}-offline`;
    const button = `id:${id}-unavailable-local`;
    expect(app.accessibility(button)).toMatchObject({ name: "Use this computer", role: "button", disabled: false });
    await app.press(button);
    await app.waitFor(`id:${id}-contents`);
    expect(app.texts()).toContain("Global");
    expect(app.count(`id:${id}-unavailable`)).toBe(0);
    expect(probeCount(app, `${id}:select:opencode:null:null`)).toBe(1);
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { isolatedSpacesSettingsStates } from "../../src/ui/isolated-spaces-settings.states";
import reactDark from "../../units/isolated-spaces-settings/react.dark.layout.json";
import reactLight from "../../units/isolated-spaces-settings/react.light.layout.json";
import type { App } from "nsh/test";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (state: string) => `isolated-spaces-settings-${state}`;
const target = (state: string, part: string) => `id:${id(state)}-${part}`;
const openState = (state: string) => {
  const frame = isolatedSpacesSettingsStates.find((entry) => entry.id === id(state));
  if (!frame) throw new Error(`Unknown isolated spaces fixture ${state}`);
  return openUnit("isolated-spaces-settings", { width: frame.width + 32 }, { state: frame.id });
};

function expectRow(app: App, row: string, checked: boolean, disabled = false) {
  expect(app.accessibility(row)).toMatchObject({ role: "button", pressed: String(checked), disabled });
  expect(app.accessibility(`${row}-checkbox`)).toMatchObject({ role: "checkbox", checked: String(checked), disabled });
}

describe("IsolatedSpacesSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the disabled view and toggle match React, ${scheme}`, async () => {
      const app = await openUnit("isolated-spaces-settings", { colorScheme: scheme });
      for (const selector of ["controls", "enabled"]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${id("disabled")}-${selector}`);
        if (!expected) throw new Error(`Missing React layout for ${selector}`);
        // React's id is on the checkbox, NSH's on the row around it.
        const part = selector === "enabled" ? "enabled-checkbox" : selector;
        expectReactBox({ id: expected?.testID, height: app.layout(target("disabled", part))?.height, fill: app.viewStyle(target("disabled", part))?.backgroundColor ?? null }, {
          id: expected?.testID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("isolated-spaces-settings");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("turns on once, reports the save and does not reset disabled-space state", async () => {
    const app = await openState("disabled");
    const toggle = target("disabled", "enabled");
    expectRow(app, toggle, false);
    expect(app.count(target("disabled", "places"))).toBe(0);
    await app.press(toggle);
    await app.waitUntil(() => probeCount(app, `${id("disabled")}:refresh`) === 1);
    expectRow(app, toggle, true);
    expect(app.count(target("disabled", "places"))).toBe(1);
    expect(probeCount(app, `${id("disabled")}:switch:true`)).toBe(1);
    expect(probeCount(app, `${id("disabled")}:save:saved`)).toBe(1);
    expect(probeCount(app, `${id("disabled")}:forget`)).toBe(0);
  });

  test("reads again before switching off and waits for explicit confirmation if spaces may be running", async () => {
    for (const [state, copy] of [
      ["one-running", "1 running space will stop. Files are kept."],
      ["several-running", "2 running spaces will stop. Files are kept."],
      ["unknown", "Can't check running spaces. They may keep running."],
      ["read-error", "Can't check running spaces. They may keep running."],
    ]) {
      const app = await openState(state);
      const toggle = target(state, "enabled");
      await app.press(toggle);
      await app.waitFor(target(state, "notice"));
      expect(app.texts()).toContain(copy);
      expect(probeCount(app, `${id(state)}:read`)).toBe(2);
      expect(probeCount(app, `${id(state)}:switch:false`)).toBe(0);
      expectRow(app, toggle, true, true);
      expect(app.accessibility(target(state, "confirm"))).toMatchObject({ role: "button", name: "Turn off" });
      await app.press(target(state, "cancel"));
      expect(app.count(target(state, "notice"))).toBe(0);
      expectRow(app, toggle, true);
      expect(probeCount(app, `${id(state)}:switch:false`)).toBe(0);
    }
  });

  test("records remaining spaces separately and clears local state after the server disables spaces", async () => {
    const state = "partial-stop";
    const app = await openState(state);
    await app.press(target(state, "enabled"));
    await app.press(target(state, "confirm"));
    const remaining = target(state, "still-running-000000000001");
    await app.waitFor(remaining);
    expect(app.texts().some((text) => text.startsWith('Could not stop "Підготовка змін":'))).toBe(true);
    expectRow(app, target(state, "enabled"), false);
    expect(probeCount(app, `${id(state)}:switch:false`)).toBe(1);
    expect(probeCount(app, `${id(state)}:forget`)).toBe(1);
    expect(probeCount(app, `${id(state)}:reset-access`)).toBe(1);
  });

  test("switches off directly when the read confirms there are no running spaces", async () => {
    const app = await openState("enabled");
    await app.press(target("enabled", "enabled"));
    await app.waitUntil(() => probeCount(app, `${id("enabled")}:switch:false`) === 1);
    expect(app.count(target("enabled", "notice"))).toBe(0);
    expectRow(app, target("enabled", "enabled"), false);
  });

  test("switch failure leaves the feature off; a pending write disables repeat presses", async () => {
    const failed = await openState("switch-error");
    await failed.press(target("switch-error", "enabled"));
    await failed.waitFor(target("switch-error", "switch-error"));
    expectRow(failed, target("switch-error", "enabled"), false);
    const saving = await openState("switch-saving");
    const toggle = target("switch-saving", "enabled");
    await saving.press(toggle);
    expect(saving.accessibility(toggle)?.disabled).toBe(true);
    await expect(saving.press(toggle)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(saving, `${id("switch-saving")}:switch:true`)).toBe(1);
  });

  test("idle stop resets to four hours and restores the previous number on write failure", async () => {
    for (const [state, expected] of [["enabled", "4"], ["idle-rollback", "8"]]) {
      const app = await openState(state);
      const hours = target(state, "hours");
      await app.waitFor(hours);
      expect(app.value(hours)).toBe("8");
      const reset = target(state, "reset");
      expect(app.accessibility(reset)).toMatchObject({ role: "button", name: "Reset to 4 hours" });
      await app.press(reset);
      await app.waitUntil(() => probeCount(app, `${id(state)}:idle:true:4`) === 1);
      expect(app.value(hours)).toBe(expected);
      expect(app.accessibility(reset)?.disabled).toBe(expected === "4");
    }
  });

  test("loads the idle setting without confusing it with an error or a disabled setting", async () => {
    const unread = await openState("idle-unread");
    expect(unread.count(target("idle-unread", "idle-toggle"))).toBe(0);
    expect(unread.count(target("idle-unread", "idle-error"))).toBe(0);
    const failed = await openState("idle-error");
    await failed.waitFor(target("idle-error", "idle-error"));
    expect(failed.count(target("idle-error", "idle-toggle"))).toBe(0);
    const off = await openState("idle-off");
    await off.waitFor(target("idle-off", "idle-toggle"));
    expectRow(off, target("idle-off", "idle-toggle"), false);
    expect(off.count(target("idle-off", "hours"))).toBe(0);
  });
});

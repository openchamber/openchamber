import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sessionWorkSettingsStates } from "../../src/ui/session-work-settings.states";
import reactDark from "../../units/session-work-settings/react.dark.layout.json";
import reactLight from "../../units/session-work-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "session-work-settings";
const BASE = `${UNIT}-base`;
const controls = [
  ["show-chats", "Show chats in the sidebar"],
  ["show-subagents", "Show subagent sessions"],
  ["work-enabled", "Show sessions in work"],
  ["done-hint", "Looks done hint"],
] as const;

const openState = (state: string) => openUnit(UNIT, {}, { state: `${UNIT}-${state}` });
const selector = (state: string, part: string) => `id:${UNIT}-${state}-${part}`;
const checkbox = (state: string, part: (typeof controls)[number][0]) => selector(state, `${part}-checkbox`);
const picker = (state: string) => selector(state, "auto-done");
const count = (app: App, state: string, call: string) => probeCount(app, `${UNIT}-${state}:${call}`);

describe("SessionWorkSettings", () => {
  for (const [colorScheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`the sidebar section, its controls and text match the React layout (${colorScheme})`, async () => {
      type Node = { testID: string | null; bounds: { height: number }; background: string | null; text: string | null };
      const nodes: Node[] = react.nodes;
      const app = await openUnit(UNIT, { colorScheme });
      const parts = [
        `${BASE}-frame`, BASE,
        ...controls.map(([part]) => `${BASE}-${part}`),
        `${BASE}-auto-done-row`, `${BASE}-auto-done`,
      ];
      for (const id of parts) {
        const expected = nodes.find((node) => node.testID === id);
        expect({ id, found: expected !== undefined }).toEqual({ id, found: true });
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(nodes.find((node) => node.testID === `${BASE}-auto-done`)?.text).toBe("10 days");
      for (const node of nodes) {
        if (node.testID?.startsWith(BASE) && node.text?.trim()) expect(app.texts()).toContain(node.text.trim());
      }
    });
  }

  for (const state of sessionWorkSettingsStates) {
    test(`${state.id} mounts the section and its platform-specific controls`, async () => {
      const app = await openUnit(UNIT, {}, { state: state.id });
      await app.waitFor(`id:${state.id}-frame`);
      expect(app.count(`id:${state.id}`)).toBe(1);
      expect(app.layout(`id:${state.id}-frame`)?.width).toBe(state.width);
      expect(app.count(`id:${state.id}-show-chats`)).toBe(state.vscodeRuntime ? 0 : 1);
      for (const part of ["show-subagents", "work-enabled", "done-hint", "auto-done-row", "auto-done"]) {
        expect(app.count(`id:${state.id}-${part}`)).toBe(1);
      }
      if (state.locale === "ar") {
        expect(app.texts()).toContain("إظهار الجلسات قيد العمل");
        expect(app.texts()).toContain("متوقف");
      }
    });
  }

  test("the rows are toggle buttons, their checkboxes have names, and the picker is a combobox", async () => {
    const app = await openState("base");
    for (const [part, name] of controls) {
      const checked = part === "show-chats" || part === "work-enabled";
      const disabled = part === "done-hint";
      const row = app.count(selector("base", `${part}-row`)) === 1 ? `${part}-row` : part;
      expect(app.accessibility(selector("base", row))).toMatchObject({ role: "button", pressed: String(checked), disabled });
      expect(app.accessibility(checkbox("base", part))).toMatchObject({
        role: "checkbox", name, checked: String(checked), disabled,
      });
    }
    expect(app.accessibility(picker("base"))).toMatchObject({
      role: "combobox", name: "Auto-close inactive work", expanded: false, disabled: false,
    });
  });

  test("a row press and a direct checkbox press write the new display values once", async () => {
    const app = await openState("base");
    await app.press(selector("base", "show-chats"));
    expect(count(app, "base", "chats:false")).toBe(1);
    expect(app.accessibility(checkbox("base", "show-chats"))?.checked).toBe("false");
    await app.press(checkbox("base", "show-subagents"));
    expect(count(app, "base", "subagents:true")).toBe(1);
    expect(app.accessibility(checkbox("base", "show-subagents"))?.checked).toBe("true");
    expect(count(app, "base", "subagents:false")).toBe(0);
  });

  test("Tab stops first on the row then its checkbox; Enter activates only the row and Space toggles the checkbox", async () => {
    const app = await openState("base");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(count(app, "base", "chats:false")).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(count(app, "base", "chats:true")).toBe(0);
    await app.keyboard.press("space");
    expect(count(app, "base", "chats:true")).toBe(1);
  });

  for (const state of ["saved-jev-missing", "saved-work-off"]) {
    test(`${state}: a saved done hint stays on and can still be turned off`, async () => {
      const app = await openState(state);
      const hint = checkbox(state, "done-hint");
      expect(app.accessibility(hint)).toMatchObject({ checked: "true", disabled: false });
      expect(app.count(selector(state, "access"))).toBe(state === "saved-jev-missing" ? 1 : 0);
      await app.press(hint);
      expect(count(app, state, "hint:false")).toBe(1);
      expect(app.accessibility(hint)).toMatchObject({ checked: "false", disabled: true });
    });
  }

  for (const state of ["base", "work-off"]) {
    test(`${state}: an unsaved done hint cannot turn on while a prerequisite is missing`, async () => {
      const app = await openState(state);
      const hint = checkbox(state, "done-hint");
      expect(app.accessibility(hint)).toMatchObject({ checked: "false", disabled: true });
      await expect(app.press(hint)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(count(app, state, "hint:true")).toBe(0);
    });
  }

  test("working sessions with Jev can turn the hint on; turning work off disables auto-close without clearing its value", async () => {
    const app = await openState("ready");
    const hint = checkbox("ready", "done-hint");
    expect(app.accessibility(checkbox("ready", "show-subagents"))?.checked).toBe("true");
    expect(app.accessibility(hint)).toMatchObject({ checked: "false", disabled: false });
    expect(app.count(selector("ready", "access"))).toBe(0);
    await app.press(picker("ready"));
    await app.press(selector("ready", "auto-done-item-7"));
    await app.press(hint);
    expect(count(app, "ready", "hint:true")).toBe(1);
    expect(app.accessibility(hint)?.checked).toBe("true");
    await app.press(checkbox("ready", "work-enabled"));
    expect(count(app, "ready", "work:false")).toBe(1);
    expect(app.accessibility(picker("ready"))).toMatchObject({ disabled: true, expanded: false });
    await expect(app.press(picker("ready"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(count(app, "ready", "reset-cooldown")).toBe(1);
    expect(count(app, "ready", "days:0")).toBe(0);
    expect(app.texts()).toContain("7 days");
  });

  test("Jev setup is a separate action, and enterprise mode only shows the explanation", async () => {
    const app = await openState("saved-jev-missing");
    const setup = selector("saved-jev-missing", "access-link");
    expect(app.accessibility(setup)).toMatchObject({ role: "button", name: "Set up access", disabled: false });
    await app.press(setup);
    expect(count(app, "saved-jev-missing", "classification-providers")).toBe(1);
    expect(count(app, "saved-jev-missing", "hint:false")).toBe(0);
    const enterprise = await openState("enterprise");
    expect(enterprise.texts()).toContain("Needs Jev, which enterprise mode keeps off on this server.");
    expect(enterprise.count(selector("enterprise", "access-link"))).toBe(0);
  });

  test("Tab reaches Jev setup after the done hint, and Enter only opens classification providers", async () => {
    const app = await openState("saved-jev-missing");
    for (let tab = 0; tab < 12; tab++) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(count(app, "saved-jev-missing", "classification-providers")).toBe(1);
    expect(app.accessibility(checkbox("saved-jev-missing", "done-hint"))?.checked).toBe("true");
  });

  for (const [part, description] of [
    ["show-subagents", "Lists the sessions an agent spawns"],
    ["work-enabled", "A block in the sidebar, under Chats"],
    ["done-hint", "After a turn, Jev reads it"],
    ["auto-done-row", "Automatically marks sessions in work as done"],
  ]) {
    test(`${part} has its own info button and a tooltip independent of the setting`, async () => {
      const app = await openState("ready");
      const info = selector("ready", `${part}-info-trigger`);
      const content = selector("ready", `${part}-info-popup`);
      expect(app.accessibility(info)).toMatchObject({ name: "More information", role: "button", disabled: false });
      await app.hover(info);
      await app.waitFor(content);
      expect(app.texts().some((text) => text.startsWith(description))).toBe(true);
      await app.keyboard.press("escape");
      await app.waitUntil(() => !app.shows(content));
      await app.hover("id:fixture");
      await app.press(info);
      await app.waitFor(content);
      await app.press(info);
      await app.waitUntil(() => !app.shows(content));
      expect(count(app, "ready", "hint:true")).toBe(0);
      expect(count(app, "ready", "work:false")).toBe(0);
      expect(count(app, "ready", "subagents:false")).toBe(0);
    });
  }

  test("Tab skips the disabled done-hint row and checkbox, but its info button still takes focus", async () => {
    const app = await openState("work-off");
    for (let tab = 0; tab < 9; tab++) await app.keyboard.press("tab");
    await app.waitFor(selector("work-off", "done-hint-info-popup"));
    expect(app.accessibility(checkbox("work-off", "done-hint"))?.checked).toBe("false");
    expect(count(app, "work-off", "hint:true")).toBe(0);
  });

  test("auto-close sorts and deduplicates its options and includes the saved custom number of days", async () => {
    const app = await openState("base");
    await app.press(picker("base"));
    await app.waitFor(selector("base", "auto-done-item-30"));
    expect(app.accessibility(picker("base"))?.expanded).toBe(true);
    const labels = ["Off", "3 days", "7 days", "10 days", "14 days", "30 days"];
    const options = [0, 3, 7, 10, 14, 30];
    for (const [index, day] of options.entries()) {
      expect(app.count(selector("base", `auto-done-item-${day}`))).toBe(1);
      expect(app.accessibility(`role:option[${labels[index]}]`)).toMatchObject({ selected: day === 10, disabled: false });
    }
    expect(app.texts().slice(-labels.length)).toEqual(labels);

    await app.press(selector("base", "auto-done-item-14"));
    expect(count(app, "base", "days:14")).toBe(1);
    expect(count(app, "base", "reset-cooldown")).toBe(1);
    expect(app.accessibility(picker("base"))?.expanded).toBe(false);

    await app.press(picker("base"));
    expect(app.count(selector("base", "auto-done-item-10"))).toBe(0);
    await app.press(selector("base", "auto-done-item-0"));
    expect(count(app, "base", "days:0")).toBe(1);
    expect(count(app, "base", "reset-cooldown")).toBe(1);
    expect(app.texts()).toContain("Off");
  });

  test("the default day list opens from the keyboard, chooses with Enter and returns focus on Escape", async () => {
    const app = await openState("ready");
    for (let tab = 0; tab < 13; tab++) await app.keyboard.press("tab");
    await app.keyboard.press("arrowdown");
    await app.waitFor(selector("ready", "auto-done-item-30"));
    await app.keyboard.press("end");
    await app.keyboard.press("arrowup");
    await app.keyboard.press("enter");
    expect(count(app, "ready", "days:14")).toBe(1);
    expect(count(app, "ready", "reset-cooldown")).toBe(1);
    expect(app.accessibility(picker("ready"))?.expanded).toBe(false);
    await app.keyboard.press("space");
    await app.waitFor(selector("ready", "auto-done-item-14"));
    await app.keyboard.press("escape");
    expect(app.accessibility(picker("ready"))?.expanded).toBe(false);
    await app.keyboard.press("arrowdown");
    expect(app.accessibility(picker("ready"))?.expanded).toBe(true);
    expect(count(app, "ready", "days:14")).toBe(1);
  });
});

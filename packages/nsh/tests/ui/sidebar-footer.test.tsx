import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sidebarFooterStates } from "../../src/ui/sidebar-footer.states";
import interactions from "../../units/sidebar-footer/interactions.json";
import reactDark from "../../units/sidebar-footer/react.dark.layout.json";
import reactLight from "../../units/sidebar-footer/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "sidebar-footer";
const base = `${unit}-base`;
const settings = `${base}-settings`;
const update = `${base}-update`;
const selector = (id: string) => `id:${id}`;
const popup = (id: string) => selector(`${id}-tooltip`);
const settingsProbe = `${base}:onOpenSettings`;
const updateProbe = `${base}:onOpenUpdate`;

function expectButton(app: App, id: string, name: string) {
  expect(app.count(selector(id))).toBe(1);
  expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name, disabled: false });
}

async function play(app: App, state: string) {
  const scenario = interactions.find(({ id }) => id === `${unit}-${state}`);
  if (!scenario) throw new Error(`Unknown sidebar footer scenario: ${state}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

describe("SidebarFooter", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the frames, controls and icons in React (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const dump: ReferenceDump = reference;
      const ids = new Set(dump.nodes.map(({ testID }) => testID));
      for (const { id, props } of sidebarFooterStates) {
        expect(ids.has(`${id}-frame`)).toBe(true);
        const visible = props.showRuntimeButtons !== false || props.showUpdateButton !== false;
        expect(ids.has(id)).toBe(visible);
        expect(app.count(selector(id))).toBe(visible ? 1 : 0);
        for (const [part, shown, name] of [
          ["settings", props.showRuntimeButtons !== false, "Settings"],
          ["update", props.showUpdateButton !== false, "Update"],
        ] as const) {
          const partId = `${id}-${part}`;
          expect(ids.has(partId)).toBe(shown);
          expect(ids.has(`${partId}-icon`)).toBe(shown);
          if (shown) {
            expectButton(app, partId, name);
          } else {
            expect(app.count(selector(partId))).toBe(0);
          }
        }
      }
      expectReferenceBoxes(app, dump);
      const texts = app.texts();
      for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
    });

    for (const [part, id, label] of [["settings", settings, "Settings"], ["update", update, "Update"]] as const) {
      test(`${label} shows React's hover fill and tooltip above the button (${scheme})`, async () => {
        const app = await openUnit(unit, { platform: "linux", colorScheme: scheme, clock: {} });
        expect(app.shows(popup(id))).toBe(false);
        await play(app, `${part}-hover`);
        expect(app.texts()).toContain(label);
        expectReactBox({ id, hover: app.viewStyle(selector(id))?.backgroundColor }, { id, hover: referenceState(reference, id, "hover") });
        const trigger = app.layout(selector(id));
        const tip = app.layout(popup(id));
        expect(trigger).not.toBeNull();
        expect(tip).not.toBeNull();
        expect(trigger!.y - tip!.y - tip!.height).toBe(4);
        expect(probeCount(app, settingsProbe)).toBe(0);
        expect(probeCount(app, updateProbe)).toBe(0);
      });
    }
  }

  test("a hidden action is absent and takes no press", async () => {
    const app = await openUnit(unit);
    for (const [state, part, action] of [
      ["update-only", "settings", "onOpenSettings"],
      ["settings-only", "update", "onOpenUpdate"],
      ["empty", "settings", "onOpenSettings"],
      ["empty", "update", "onOpenUpdate"],
    ] as const) {
      const id = `${unit}-${state}`;
      await expect(app.press(selector(`${id}-${part}`))).rejects.toThrow();
      expect(probeCount(app, `${id}:${action}`)).toBe(0);
    }
  });

  for (const [part, id, selected, other] of [
    ["settings", settings, settingsProbe, updateProbe],
    ["update", update, updateProbe, settingsProbe],
  ] as const) {
    test(`pressing ${part} closes its tooltip and calls only its action once`, async () => {
      const app = await openUnit(unit, { clock: {} });
      await play(app, `${part}-press`);
      await app.waitFor(popup(id), { state: "gone" });
      expect(probeCount(app, selected)).toBe(1);
      expect(probeCount(app, other)).toBe(0);
    });
  }

  test("Tab moves the keyboard highlight and the tooltip from Settings to Update", async () => {
    const app = await openUnit(unit, { clock: {} });
    await play(app, "settings-focus");
    expect(app.viewStyle(selector(settings))?.backgroundColor).toBeTruthy();
    expect(app.texts()).toContain("⌘ + ,");

    const next = await openUnit(unit, { clock: {} });
    await play(next, "focus-update");
    await next.waitFor(popup(settings), { state: "gone" });
    expect(next.viewStyle(selector(settings))?.backgroundColor).toBeFalsy();
    expect(next.viewStyle(selector(update))?.backgroundColor).toBeTruthy();
    expect(probeCount(next, settingsProbe)).toBe(0);
    expect(probeCount(next, updateProbe)).toBe(0);
  });

  test("Escape dismisses the focused tooltip without activating or losing focus", async () => {
    const app = await openUnit(unit, { clock: {} });
    await play(app, "focus-dismiss");
    await app.waitFor(popup(settings), { state: "gone" });
    expect(app.viewStyle(selector(settings))?.backgroundColor).toBeTruthy();
    expect(probeCount(app, settingsProbe)).toBe(0);
    await app.keyboard.press("enter");
    expect(probeCount(app, settingsProbe)).toBe(1);
  });

  test("Enter activates Settings and Space activates Update once", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await play(app, "keyboard-activation");
    await app.waitFor(popup(update), { state: "gone" });
    expect(probeCount(app, settingsProbe)).toBe(1);
    expect(probeCount(app, updateProbe)).toBe(1);
  });

  test("a desktop runtime shows the instance trigger alongside Settings and Update", async () => {
    const app = await openUnit(unit, { clock: {} });
    await play(app, "desktop-rest");
    expectButton(app, `${unit}-desktop-settings`, "Settings");
    expectButton(app, `${unit}-desktop-update`, "Update");
    expectButton(app, `${unit}-desktop-instance`, "Open machine, usage and MCP (current: Local)");
  });

  test("the remote update uses the app-specific name and calls Update", async () => {
    const app = await openUnit(unit, { clock: {} });
    await play(app, "remote-hover");
    const id = `${unit}-remote-update`;
    expectButton(app, id, "Update app");
    expect(app.texts()).toContain("Update app");
    await app.press(selector(id));
    expect(probeCount(app, `${unit}-remote:onOpenUpdate`)).toBe(1);
  });

  test("a translated narrow footer mirrors the controls and shows the full rebound shortcut", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await play(app, "translated-hover");
    const settingsId = `${unit}-translated-settings`;
    const updateId = `${unit}-translated-update`;
    expectButton(app, settingsId, "الإعدادات");
    expectButton(app, updateId, "تحديث");
    expect(app.layout(selector(settingsId))!.x).toBeGreaterThan(app.layout(selector(updateId))!.x);
    expect(app.texts()).toContain("الإعدادات");
    expect(app.texts()).toContain("Ctrl + Super + Shift + Alt + K, Ctrl + Super + Shift + Alt + J");
  });

  test("an explicitly unassigned shortcut leaves only the Settings label", async () => {
    const app = await openUnit(unit, { clock: {} });
    await play(app, "unassigned-hover");
    expect(app.texts()).toContain("Settings");
    expect(app.texts()).not.toContain("⌘ + ,");
  });

  test("holding a finger opens the tooltip after 600 ms and leaves it up after release", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    if (!headless(app)) return;
    await app.touch([{ id: 1, actions: [{ type: "down", target: selector(settings) }] }]);
    await app.clock?.runFor(550);
    expect(app.shows(popup(settings))).toBe(false);
    await app.waitFor(popup(settings), { timeout: 150 });
    expect(app.texts()).toContain("Settings");
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    await app.clock?.runFor(1500);
    expect(app.shows(popup(settings))).toBe(true);
    await app.waitFor(popup(settings), { state: "gone", timeout: 350 });
    expect(probeCount(app, settingsProbe)).toBe(0);
    await app.press(selector(settings));
    expect(probeCount(app, settingsProbe)).toBe(1);
  });
});

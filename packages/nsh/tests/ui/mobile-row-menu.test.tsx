import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { mobileRowMenuItems, mobileRowMenuStates } from "../../src/ui/mobile-row-menu.states";
import interactions from "../../units/mobile-row-menu/interactions.json";
import reactDark from "../../units/mobile-row-menu/react.dark.layout.json";
import reactLight from "../../units/mobile-row-menu/react.light.layout.json";
import { withoutFocusLayer } from "../helpers/focus-layer";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "mobile-row-menu";
const base = `${unit}-base`;
const disabled = `${unit}-disabled`;
const opened = `${unit}-open`;
const selector = (id: string) => `id:${id}`;

async function focusRow(app: App, id: string) {
  const row = selector(id);
  for (let i = 0; i <= 2 * mobileRowMenuStates.length; i++) {
    if (app.viewStyle(row)?.backgroundColor) return;
    await app.keyboard.press("tab");
  }
  throw new Error(`Tab did not focus ${id}`);
}

describe("MobileRowMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the fixtures have React's heights and fills (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(selector(`${opened}-rename`));
      // React's fixture presses Home too: a menu opened without the pointer highlights no item.
      await app.keyboard.press("home");
      expectHeightsAndFills(app, withoutFocusLayer(react, [`${opened}-rename`]));
      for (const state of mobileRowMenuStates) {
        expect(app.shows(selector(`${state.id}-rename`))).toBe(state.defaultOpen === true);
      }
    });
  }

  test("the row buttons and menu items expose their visible names", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(`${opened}-rename`));
    const labelOf = (id: string) => reactLight.nodes.find((node: ReferenceNode & { text?: string }) => node.testID === id)?.text;
    for (const { id } of mobileRowMenuStates) {
      const row = `${id}-row`;
      const label = labelOf(row);
      expect(label).toBeDefined();
      await app.waitUntil(() => app.accessibility(selector(row))?.name === label);
      expect(app.accessibility(selector(row))).toMatchObject({ role: "button", name: label });
    }
    for (const item of mobileRowMenuItems) {
      const id = `${opened}-${item.id}`;
      expect(app.accessibility(selector(id))).toMatchObject({
        role: "menuitem",
        name: labelOf(id),
        disabled: item.disabled,
      });
    }
    for (const node of reactLight.nodes) if (node.text) expect(app.texts()).toContain(node.text);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { platform: "linux" });
      await app.waitFor(selector(`${opened}-rename`));
      for (const step of interaction.steps) {
        if (step.key) {
          await app.keyboard.press(step.key.toLowerCase());
          if (step.key === "Escape") await app.waitFor(selector(`${opened}-rename`), { state: "gone" });
        }
        if (step.focus) {
          await focusRow(app, step.focus);
        }
        if (step.waitFor) await app.waitFor(selector(step.waitFor));
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
      }

      const baseMenuOpen = interaction.id === `${unit}-keyboard-open` || interaction.id === `${unit}-hover-archive`;
      if (baseMenuOpen) {
        expect(app.shows(selector(`${base}-rename`))).toBe(true);
      } else {
        await app.waitFor(selector(`${base}-rename`), { state: "gone" });
      }
      await app.waitFor(selector(`${opened}-rename`), { state: "gone" });
      expect(app.shows(selector(`${disabled}-rename`))).toBe(false);
      expect(probeCount(app, `${base}-row`)).toBe(Number(interaction.id === `${unit}-row-press`));
      expect(probeCount(app, `${base}-rename`)).toBe(Number(interaction.id === `${unit}-item-press`));
      expect(probeCount(app, `${base}-archive`)).toBe(Number(interaction.id === `${unit}-keyboard-select`));
      expect(probeCount(app, `${disabled}-row`)).toBe(Number(interaction.id === `${unit}-disabled-keyboard`));
      if (interaction.id === `${unit}-hover-archive`) {
        const archive = reactLight.nodes.find((node: ReferenceNode) => node.testID === `${opened}-archive`);
        expectReactBox({ id: `${base}-archive`, hover: app.viewStyle(selector(`${base}-archive`))?.backgroundColor ?? null }, {
          id: `${base}-archive`, hover: archive?.states?.hover?.background,
        });
      }
    });
  }

  test("a secondary click opens the menu, and a disabled item cannot be chosen", async () => {
    const app = await openUnit(unit, {}, { closed: "true" });
    await app.rightClick(selector(`${base}-row`));
    await app.waitFor(selector(`${base}-pin`));
    expect(app.accessibility(selector(`${base}-pin`))?.disabled).toBe(true);
    await expect(app.press(selector(`${base}-pin`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${base}-pin`)).toBe(0);
    expect(app.shows(selector(`${base}-rename`))).toBe(true);
    await app.keyboard.press("escape");
    await app.waitFor(selector(`${base}-rename`), { state: "gone" });
    await app.rightClick(selector(`${disabled}-row`));
    expect(app.shows(selector(`${disabled}-rename`))).toBe(false);
    await app.press(selector(`${disabled}-row`));
    expect(probeCount(app, `${disabled}-row`)).toBe(1);
  });

  test("Ctrl+N and Ctrl+P move between enabled actions", async () => {
    const app = await openUnit(unit, {}, { closed: "true" });
    await app.rightClick(selector(`${base}-row`));
    await app.waitFor(selector(`${base}-rename`));
    const rename = selector(`${base}-rename`);
    const archive = selector(`${base}-archive`);
    await app.keyboard.press("ctrl+n");
    await app.waitUntil(() => Boolean(app.viewStyle(rename)?.backgroundColor));
    await app.keyboard.press("ctrl+n");
    await app.waitUntil(() => Boolean(app.viewStyle(archive)?.backgroundColor));
    await app.keyboard.press("ctrl+p");
    await app.waitUntil(() => Boolean(app.viewStyle(rename)?.backgroundColor));
    await app.keyboard.press("enter");
    expect(probeCount(app, `${base}-rename`)).toBe(1);
    expect(probeCount(app, `${base}-pin`)).toBe(0);
    await app.waitFor(rename, { state: "gone" });
  });

  test("a hold opens the menu without activating the row, and a later tap activates it once", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} }, { closed: "true" });
    if (!headless(app)) return;
    const row = selector(`${base}-row`);
    await app.longPress(row);
    await app.waitFor(selector(`${base}-rename`));
    expect(probeCount(app, `${base}-row`)).toBe(0);
    await app.press(selector(`${base}-rename`));
    expect(probeCount(app, `${base}-rename`)).toBe(1);
    await app.waitFor(selector(`${base}-rename`), { state: "gone" });
    await app.press(row);
    expect(probeCount(app, `${base}-row`)).toBe(1);
  });
});

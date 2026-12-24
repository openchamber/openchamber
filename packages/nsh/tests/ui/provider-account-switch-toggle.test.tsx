import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  providerAccountSwitchToggleId as id,
  providerAccountSwitchToggleStates,
} from "../../src/ui/provider-account-switch-toggle.states";
import interactions from "../../units/provider-account-switch-toggle/interactions.json";
import reactDark from "../../units/provider-account-switch-toggle/react.dark.layout.json";
import reactLight from "../../units/provider-account-switch-toggle/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill, type ReferenceNode } from "../helpers/reference-a";

const switchLabel = "Changer de compte quand l’un atteint sa limite d’utilisation";
const borrowLabel = "Utiliser le compte suivant quand l’un atteint sa limite d’utilisation";
const infoLabel = "Plus d’informations";
const switchInfo = "Quand le compte actif atteint sa limite d’utilisation, le compte suivant devient actif pour toutes les sessions et le travail continue dessus. Fonctionne quand OpenChamber lance OpenCode lui-même.";
const borrowInfo = "Quand le compte actif atteint sa limite d’utilisation, les discussions continuent sur le compte suivant jusqu’à la réinitialisation de la limite. Le compte actif ne change pas. Fonctionne quand OpenChamber lance OpenCode lui-même.";
const needsAccounts = "Ajoutez un autre compte pour utiliser cette option.";
const unavailable = "Indisponible";
const saveFailed = "Échec de l’enregistrement";

async function openToggle(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit("provider-account-switch-toggle", { colorScheme });
  await app.waitFor(`id:${id("rtl")}`);
  return app;
}

const nativeID = (target: string) => target.replace(/-info$/, "-info-trigger").replace(/-info-tooltip$/, "-info-popup");

async function play(app: App, name: string) {
  const interaction = interactions.find((entry) => entry.id === id(name));
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${nativeID(step.press)}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${nativeID(step.hover)}`);
    else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${nativeID(step.waitFor)}`);
    else if ("key" in step && step.key !== undefined) {
      const key = step.key === " " ? "space" : step.key === "Enter" ? "return" : step.key.toLowerCase();
      await app.keyboard.press(key);
    }
  }
}

describe("ProviderAccountSwitchToggle", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill and text in ${scheme}`, async () => {
      const app = await openToggle(scheme);
      const nodes: (ReferenceNode & { text?: string | null })[] = react.nodes;
      for (const state of providerAccountSwitchToggleStates) {
        expect(nodes.find((node) => node.testID === state.id)).toBeTruthy();
        const label = nodes.find((node) => node.testID === `${state.id}-label`);
        expect(label?.text).toBe(state.props.borrows ? borrowLabel : switchLabel);
        expect(app.texts()).toContain(label?.text);
      }
      for (const node of nodes) {
        if (node.text) expect(app.texts()).toContain(node.text);
      }
      expectHeightsAndFills(app, { nodes: nodes.map(node => ({ ...node, testID: nativeID(node.testID) })) });
    });

    test(`the checkbox hover takes React's fill in ${scheme}`, async () => {
      const app = await openToggle(scheme);
      expect(react.nodes.some((node: ReferenceNode) => node.testID === id("off-checkbox"))).toBe(true);
      await expectHoverFill(app, react, id("off-checkbox"));
    });
  }

  test("names the row, checkbox and information button in every state", async () => {
    const app = await openToggle();
    for (const state of providerAccountSwitchToggleStates) {
      const { enabled, pending, accountCount, borrows } = state.props;
      const label = borrows ? borrowLabel : switchLabel;
      const disabled = enabled == null || pending === true || accountCount < 2;
      const checked = String(accountCount > 1 && enabled === true);
      const row = app.accessibility(`id:${state.id}`);
      expect(row).toMatchObject({ role: "button", disabled, pressed: checked });
      expect(row?.name).toContain(label);
      expect(app.accessibility(`id:${state.id}-checkbox`)).toMatchObject({ role: "checkbox", name: label, disabled, checked });
      expect(app.accessibility(`id:${state.id}-info-trigger`)).toMatchObject({ role: "button", name: infoLabel, disabled: false });
    }
  });

  test("explains an account requirement and distinguishes read and write failures", async () => {
    const app = await openToggle();
    for (const [name, text] of [
      ["no-accounts", needsAccounts],
      ["narrow", needsAccounts],
      ["unavailable", unavailable],
      ["save-failed", saveFailed],
    ]) {
      expect(app.shows(`id:${id(name)}-frame >> text:${text}`)).toBe(true);
    }
    for (const name of ["loading", "pending-off", "pending-on"]) {
      expect(app.shows(`id:${id(`${name}-description`)}`)).toBe(false);
    }
  });

  test("disabled rows and boxes never request a change", async () => {
    const app = await openToggle();
    for (const name of ["no-accounts", "narrow", "loading", "unavailable", "pending-off", "pending-on"]) {
      for (const selector of [id(name), id(`${name}-checkbox`)]) {
        try {
          await app.press(`id:${selector}`);
        } catch (error) {
          expect(error).toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        }
      }
      expect(probeCount(app, `${id(name)}:true`)).toBe(0);
      expect(probeCount(app, `${id(name)}:false`)).toBe(0);
    }
  });

  for (const [action, target, next] of [
    ["row-press", "off", true],
    ["checkbox-press", "on", false],
    ["row-enter", "off", true],
    ["row-space", "off", true],
    ["checkbox-space", "off", true],
    ["retry", "save-failed", false],
  ] as const) {
    test(`${action} requests the next value exactly once`, async () => {
      const app = await openToggle();
      await play(app, action);
      expect(probeCount(app, `${id(target)}:${next}`)).toBe(1);
      expect(probeCount(app, `${id(target)}:${!next}`)).toBe(0);
      expect(app.accessibility(`id:${id(`${target}-checkbox`)}`)?.checked).toBe(String(next));
      expect(app.shows(`id:${id(`${target}-description`)}`)).toBe(false);
    });
  }

  for (const action of ["checkbox-focus", "checkbox-enter"]) {
    test(`${action} leaves the focused checkbox unchanged until Space`, async () => {
      const app = await openToggle();
      await play(app, action);
      expect(probeCount(app, `${id("off")}:true`)).toBe(0);
      expect(app.accessibility(`id:${id("off-checkbox")}`)?.checked).toBe("false");
      await app.keyboard.press("space");
      expect(probeCount(app, `${id("off")}:true`)).toBe(1);
    });
  }

  for (const [action, target, text] of [
    ["info-press", "off", switchInfo],
    ["info-hover", "borrow", borrowInfo],
    ["info-keyboard", "off", switchInfo],
    ["disabled-info", "no-accounts", switchInfo],
    ["disabled-tab-skip", "no-accounts", switchInfo],
  ] as const) {
    test(`${action} opens the right explanation without changing the setting`, async () => {
      const app = await openToggle();
      await play(app, action);
      expect(app.shows(`id:${id(`${target}-info-popup`)} >> text:${text}`)).toBe(true);
      expect(app.accessibility(`id:${id(`${target}-info-trigger`)}`)?.expanded).toBe(true);
      expect(probeCount(app, `${id(target)}:true`)).toBe(0);
      expect(probeCount(app, `${id(target)}:false`)).toBe(0);
    });
  }

  for (const action of ["info-press-close", "info-escape", "info-enter", "info-space", "info-outside"]) {
    test(`${action} dismisses the explanation`, async () => {
      const app = await openToggle();
      await play(app, action);
      await app.waitFor(`id:${id("off-info-popup")}`, { state: "gone" });
      expect(app.accessibility(`id:${id("off-info-trigger")}`)?.expanded).toBe(false);
      expect(probeCount(app, `${id("off")}:true`)).toBe(0);
      expect(probeCount(app, `${id("on")}:false`)).toBe(action === "info-outside" ? 1 : 0);
    });
  }
});

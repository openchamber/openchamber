import { describe, expect, test } from "nsh/test";

import { mobileNotificationsAskState, mobileNotificationsAskStates, mobileNotificationsAskUnit } from "../../src/ui/mobile-notifications-ask.states";
import interactions from "../../units/mobile-notifications-ask/interactions.json";
import reactDark from "../../units/mobile-notifications-ask/react.dark.layout.json";
import reactLight from "../../units/mobile-notifications-ask/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const base = mobileNotificationsAskState(undefined);
const references = [["light", reactLight], ["dark", reactDark]] as const;
const fixedPanelParts = ["panel-overlay", "panel-header", "panel-close", "panel-footer"];

describe("MobileNotificationsAsk", () => {
  for (const [scheme, reference] of references) {
    test(`the default prompt has React's height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit(mobileNotificationsAskUnit, { colorScheme: scheme });
      expectHeightsAndFills(app, reference);
      for (const node of reference.nodes) {
        if (node.text) expect(app.texts()).toContain(node.text);
      }
    });

    for (const state of mobileNotificationsAskStates) {
      test(`${state.id} renders its frame and prompt state in ${scheme}`, async () => {
        const app = await openUnit(mobileNotificationsAskUnit, { width: state.width, colorScheme: scheme }, { state: state.id });
        expect(app.layout(`id:${state.id}-frame`)?.width).toBe(state.width);
        if (!state.props.ask) {
          expect(app.shows("id:panel-sheet")).toBe(false);
          return;
        }
        await app.waitFor(`id:${state.id}-description`);
        expectHeightsAndFills(app, reference, fixedPanelParts);
        expect(app.layout(`id:${state.id}-description`)?.clipped).toBe(false);
        const warning = app.layout(`id:${state.id}-warning`);
        expect(warning !== null).toBe(state.props.ask.blocked);
        if (warning) expect(warning.clipped).toBe(false);
        expect(app.shows(`id:${state.id}-turn-on`)).toBe(!state.props.ask.blocked);
        if (state.locale === "de") expect(app.texts()).toContain("Benachrichtigungen einschalten?");
        if (state.locale === "ar") {
          expect(app.texts()).toContain("تشغيل الإشعارات؟");
          const notNow = app.layout(`id:${state.id}-not-now`);
          const turnOn = app.layout(`id:${state.id}-turn-on`);
          expect(notNow?.x).toBeGreaterThan(turnOn?.x ?? Number.POSITIVE_INFINITY);
        }
      });
    }
  }

  test("the prompt and all three controls have their accessible names", async () => {
    const app = await openUnit(mobileNotificationsAskUnit);
    expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: "Turn on notifications?" });
    expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: "Close" });
    expect(app.accessibility(`id:${base.id}-not-now`)).toMatchObject({ role: "button", name: "Not now" });
    expect(app.accessibility(`id:${base.id}-turn-on`)).toMatchObject({ role: "button", name: "Turn on" });
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const state = mobileNotificationsAskState(interaction.from);
      const app = await openUnit(mobileNotificationsAskUnit, {}, { state: state.id });
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("hover" in step) await expectHoverFill(app, reactLight, step.hover);
      }

      const turnOn = `id:${state.id}-turn-on`;
      if (interaction.id.endsWith("-hover-not-now")) {
        expect(probeCount(app, "decline")).toBe(0);
        expect(probeCount(app, "turn-on")).toBe(0);
      } else if (interaction.id.endsWith("-busy")) {
        expect(app.accessibility(turnOn)).toMatchObject({ role: "button", name: "Turn on", disabled: true });
        await expect(app.press(turnOn)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(probeCount(app, "turn-on")).toBe(1);
        expect(probeCount(app, "decline")).toBe(0);
        await app.press(`id:${state.id}-not-now`);
        expect(app.shows("id:panel-sheet")).toBe(false);
        expect(probeCount(app, "decline")).toBe(1);
        expect(probeCount(app, "ask:closed")).toBe(1);
      } else if (interaction.id.endsWith("-denied")) {
        expect(app.shows(turnOn)).toBe(false);
        expect(probeCount(app, "turn-on")).toBe(1);
        expect(probeCount(app, "decline")).toBe(1);
        expect(probeCount(app, "ask:blocked")).toBe(1);
        await app.press(`id:${state.id}-not-now`);
        expect(app.shows("id:panel-sheet")).toBe(false);
        expect(probeCount(app, "decline")).toBe(2);
      } else {
        const declined = state.permission === "blocked";
        expect(app.shows("id:panel-sheet")).toBe(false);
        expect(probeCount(app, "turn-on")).toBe(declined ? 0 : 1);
        expect(probeCount(app, "decline")).toBe(declined ? 1 : 0);
        expect(probeCount(app, "ask:closed")).toBe(1);
      }
    });
  }
});

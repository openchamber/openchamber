import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { guestHostsStates } from "../../src/ui/guest-hosts.states";
import type { GuestHostsProps } from "../../src/ui/guest-hosts";
import interactions from "../../units/guest-hosts/interactions.json";
import reactDark from "../../units/guest-hosts/react.dark.layout.json";
import reactLight from "../../units/guest-hosts/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const first = "id:guest-hosts-action-first";
const second = "id:guest-hosts-action-second";
const resolver = "id:guest-hosts-resolve-fixture-extension";
const attachDialog = `role:dialog[${guestHostsStates["guest-hosts-narrow"].props.dialogRequest.guestId}]`;
const modelDialog = "role:dialog[Select model]";

const openPanes = (app: App, pane: string) =>
  probeCount(app, `guest-hosts-pane-opened:${pane}`) - probeCount(app, `guest-hosts-pane-closed:${pane}`);

async function play(app: App, interaction: (typeof interactions)[number]) {
  if (interaction.from === "guest-hosts-narrow") await app.waitFor(attachDialog);
  if (interaction.from === "guest-hosts-picker-loading") await app.waitFor(modelDialog);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) {
      await app.press(`id:${step.press}`);
      expect(probeCount(app, step.press)).toBe(1);
    }
    if ("key" in step && step.key === "Escape") await app.keyboard.press("escape");
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("GuestHosts", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the measured frame heights and fills, ${scheme}`, async () => {
      for (const id of ["guest-hosts-base", "guest-hosts-base-frame"]) {
        expect(react.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
      }
      for (const state of Object.keys(guestHostsStates)) {
        const expected = react.nodes.filter((node: { testID: string | null }) => node.testID === state || node.testID === `${state}-frame`);
        if (expected.length === 0 && state !== "guest-hosts-base") continue;
        const app = await openUnit("guest-hosts", { colorScheme: scheme }, { state });
        await app.waitFor(`id:${state}`);
        if (state === "guest-hosts-base") expect(expected.length).toBeGreaterThan(0);
        for (const node of expected) {
          const selector = `id:${node.testID}`;
          const layout = app.layout(selector);
          if (!layout) throw new Error(`Expected ${node.testID} in both fixtures`);
          expectReactBox({ id: node.testID, height: layout.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: node.testID, height: node.bounds.height, fill: node.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("guest-hosts");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("guest-hosts", {}, { state: interaction.from });
      await play(app, interaction);
      switch (interaction.id) {
        case "guest-hosts-open-attachment":
          await app.waitFor(attachDialog);
          expect(app.accessibility(attachDialog)?.role).toBe("dialog");
          expect(app.accessibility(`${attachDialog} >> role:button[Close]`)?.name).toBe("Close");
          await app.press(`${attachDialog} >> role:button[Close]`);
          await app.waitFor(attachDialog, { state: "gone" });
          expect(probeCount(app, "guest-hosts-dialog-closed")).toBe(1);
          break;
        case "guest-hosts-dismiss-attachment":
          await app.waitFor(attachDialog, { state: "gone" });
          expect(probeCount(app, "guest-hosts-dialog-closed")).toBe(1);
          break;
        case "guest-hosts-open-picker":
          await app.waitFor(modelDialog);
          expect(app.accessibility(modelDialog)?.name).toBe("Select model");
          expect(app.accessibility(`${modelDialog} >> role:button[Close]`)?.name).toBe("Close");
          break;
        case "guest-hosts-cancel-picker":
          await app.waitFor(modelDialog, { state: "gone" });
          expect(probeCount(app, "guest-hosts-picker-settled:null")).toBe(1);
          break;
        case "guest-hosts-open-picker-ready":
          await app.waitFor(modelDialog);
          expect(app.count(`${modelDialog} >> label:Search models`)).toBe(1);
          expect(app.texts()).toContain("Preview model");
          break;
        case "guest-hosts-open-picker-rtl":
          await app.waitFor("role:dialog[اختيار نموذج]");
          break;
        default: {
          const state = interaction.steps.find((step) => step.waitFor)?.waitFor;
          const frame = Object.entries(guestHostsStates).find(([id]) => `${id}-frame` === state)?.[1];
          const props: GuestHostsProps = frame?.props ?? {};
          for (const [selector, pane, expected] of [
            [first, "fixture-extension:first", props.actionRequests?.some((request) => request.id === "first")],
            [second, "fixture-extension:second", props.actionRequests?.some((request) => request.id === "second")],
            [resolver, "fixture-extension:resolver", props.resolveGuestId !== undefined],
          ] as const) {
            expect(openPanes(app, pane)).toBe(expected ? 1 : 0);
            expect(app.layout(selector)).toBeNull();
            expect(app.accessibility(selector)).toBeNull();
          }
          expect(app.count("role:dialog")).toBe(0);
        }
      }
    });
  }

  test("the idle controls are named and resetting twice does nothing", async () => {
    const app = await openUnit("guest-hosts");
    for (const [id, name] of [
      ["run", "Run"], ["resolve", "Commands"], ["stop", "Stop"], ["reset", "Reset"],
      ["attach", "Attach"], ["pick", "Select model"], ["pick-ready", "Recent"], ["pick-rtl", "Unavailable"],
    ] as const) {
      const control = app.accessibility(`id:guest-hosts-${id}`);
      expect(control?.role).toBe("button");
      expect(control?.name).toBe(name);
    }
    await expect(app.press("id:guest-hosts-reset")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "guest-hosts-reset")).toBe(0);
    expect(app.count("role:dialog")).toBe(0);
  });

  test("a ready catalog lets the model request settle with the selected provider and model", async () => {
    const app = await openUnit("guest-hosts-picker-ready");
    await app.waitFor(modelDialog);
    await app.type("label:Search models", "Preview model");
    await app.waitFor("text:Preview model");
    await app.press("text:Preview model");
    await app.waitFor(modelDialog, { state: "gone" });
    expect(probeCount(app, "guest-hosts-picker-settled:fixture:preview")).toBe(1);
    expect(probeCount(app, "guest-hosts-picker-settled:null")).toBe(0);
  });
});

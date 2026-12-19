import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { machineWorkDialogIds as ids, machineWorkDialogsFrameId, machineWorkDialogsStates, moveRequest } from "../../src/ui/machine-work-dialogs.states";
import interactions from "../../units/machine-work-dialogs/interactions.json";
import reactDark from "../../units/machine-work-dialogs/react.dark.layout.json";
import reactLight from "../../units/machine-work-dialogs/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const projectTitle = "Use Atlas on a machine";
const moveTitle = "Move session to This computer";
const emptyMachines = "No other machine is added yet. Add one in Settings › Machines.";
const rtlEmptyMachines = "لم تُضف جهازًا آخر بعد. أضف جهازًا من الإعدادات › الأجهزة.";

const dialog = (name: string) => `role:dialog[${name}]`;
const button = (name: string) => `role:button[${name}]`;
const closeCount = (app: App) => probeCount(app, "close");

describe("MachineWorkDialogs", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`mounts the project dialog above the React-sized frame in ${scheme}`, async () => {
      const app = await openUnit("machine-work-dialogs", { colorScheme: scheme });
      for (const id of [ids.frame, ids.project, ids.move]) {
        expect(reference.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
      }
      expectHeightsAndFills(app, reference, [ids.frame, ids.project, ids.move]);
      expect(app.accessibility(dialog(projectTitle))?.name).toBe(projectTitle);
      expect(app.texts()).toContain(emptyMachines);
    });
  }

  test("shows the same text as the React capture", async () => {
    const app = await openUnit("machine-work-dialogs");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toContain(projectTitle);
    expect(texts).toContain("Make a one-time copy or keep the project up to date. Choose any ignored files you want to take along.");
  });

  for (const state of machineWorkDialogsStates) {
    test(`renders the requested branch: ${state.id}`, async () => {
      const app = await openUnit("machine-work-dialogs", { width: state.width }, { state: state.id });
      if (!state.props.open) {
        expect(app.accessibility("role:dialog")).toBeNull();
        expect(app.accessibility(`id:${ids.project}`)).toMatchObject({ role: "button", name: projectTitle, disabled: false });
        expect(app.accessibility(`id:${ids.move}`)).toMatchObject({ role: "button", name: "Move session to a machine", disabled: false });
        return;
      }

      const frame = `id:${machineWorkDialogsFrameId(state, true)}`;
      await app.waitFor(frame);
      expect(app.layout(frame)?.width).toBe(state.width);
      if (state.props.open.kind === "use-project") {
        if (state.locale === "ar") {
          expect(app.accessibility("role:dialog")?.name).toContain(state.props.open.label);
          expect(app.texts()).toContain(rtlEmptyMachines);
          expect(app.count(button("إغلاق"))).toBe(2);
          for (const index of [0, 1]) {
            expect(app.accessibility(`${button("إغلاق")} >> nth=${index}`)).toMatchObject({ role: "button", name: "إغلاق", disabled: false });
          }
        } else {
          expect(app.accessibility(dialog(projectTitle))?.name).toBe(projectTitle);
          expect(app.texts()).toContain(emptyMachines);
        }
      } else {
        const local = state.props.open.machineId === "local";
        const title = local ? moveTitle : "Move session to a machine";
        expect(app.accessibility(dialog(title))?.name).toBe(title);
        expect(app.texts()).toContain(state.props.open.title);
        expect(app.accessibility("label:Loading")?.name).toBe("Loading");
        if (local) {
          expect(app.accessibility(button("Move"))).toMatchObject({ role: "button", name: "Move", disabled: true });
        } else {
          expect(app.accessibility(button("Move"))).toBeNull();
        }
      }
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("machine-work-dialogs", {}, { state: interaction.from });
      const moving = interaction.steps.some((step) => step.press === ids.move);
      const title = moving ? moveTitle : projectTitle;
      expect(app.accessibility("role:dialog")).toBeNull();
      for (const step of interaction.steps) {
        if (step.press) await app.press(`id:${step.press}`);
        else if (step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        else if (step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          if (step.waitFor === ids.frame) expect(app.accessibility(dialog(title))?.name).toBe(title);
        }
      }
      expect(probeCount(app, moving ? "open:move-session" : "open:use-project")).toBe(1);
      expect(probeCount(app, moving ? "open:use-project" : "open:move-session")).toBe(0);
      if (interaction.steps.some((step) => step.key === "Escape")) {
        await app.waitFor(dialog(title), { state: "gone" });
        expect(closeCount(app)).toBe(1);
      } else {
        expect(closeCount(app)).toBe(0);
        expect(app.accessibility(dialog(title))?.name).toBe(title);
      }
    });
  }

  test("a disabled Move cannot submit; pressing Close clears the request once", async () => {
    const app = await openUnit("machine-work-dialogs", {}, { state: "machine-work-dialogs-move-loading" });
    expect(app.accessibility(button("Move"))).toMatchObject({ role: "button", name: "Move", disabled: true });
    await expect(app.press(button("Move"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(closeCount(app)).toBe(0);
    expect(app.texts()).toContain(moveRequest.title);
    expect(app.accessibility("id:move-session-close")).toMatchObject({ role: "button", name: "Close", disabled: false });
    await app.press("id:move-session-close");
    await app.waitFor(dialog(moveTitle), { state: "gone" });
    expect(closeCount(app)).toBe(1);
  });
});

import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { installConflictsDialogStates } from "../../src/ui/install-conflicts-dialog.states";
import interactions from "../../units/install-conflicts-dialog/interactions.json";
import reactDark from "../../units/install-conflicts-dialog/react.dark.layout.json";
import reactLight from "../../units/install-conflicts-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { withoutTriggerSheen } from "../helpers/react-box";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "install-conflicts-dialog";
const base = `${unit}-base`;
const row = `id:${base}-row-1-decision`;
const enter = `id:${base}-continue`;
const allSkip = { "review-changes": "skip", "write-tests": "skip" };
const allOverwrite = { "review-changes": "overwrite", "write-tests": "overwrite" };
const mixed = { "review-changes": "overwrite", "write-tests": "skip" };

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if (step.press) await app.press(`id:${step.press}`);
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

function expectConfirmation(app: App, decisions: Record<string, string>) {
  expect(probeCount(app, `${base}:onConfirm`)).toBe(1);
  expect(probeCount(app, `${base}:decisions:${JSON.stringify(decisions)}`)).toBe(1);
  expect(app.shows(`id:${base}`)).toBe(true);
}

describe("InstallConflictsDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark, (id) => id.endsWith("-decision"))]] as const) {
    test(`the dialog and its controls have React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      expect(app.shows(`id:${base}`)).toBe(true);
      expectReferenceBoxes(app, react);
      const texts = app.texts();
      for (const node of react.nodes) if (node.text && node.testID !== base) expect(texts).toContain(node.text);
    });
  }

  test("shows the source and scope, names its controls, and continues with skip as the default", async () => {
    const app = await openUnit(unit);
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("Skills already exist");
    expect(dialog?.description).toBe("Some selected skills are already installed in this scope. Choose whether to skip or overwrite them.");
    expect(app.texts()).toContain("Installed in project / agents");
    expect(app.texts()).toContain("Installed in user / opencode");
    for (const [id, name] of [["skip-all", "Skip all"], ["overwrite-all", "Overwrite all"], ["cancel", "Cancel"], ["continue", "Continue"]]) {
      expect(app.accessibility(`id:${base}-${id}`)).toMatchObject({ role: "button", name });
    }
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close" });
    for (const index of [1, 2]) {
      expect(app.accessibility(`id:${base}-row-${index}-decision`)).toMatchObject({ role: "combobox", name: "Skip" });
    }
    await app.press(enter);
    expectConfirmation(app, allSkip);
  });

  test("leaves Continue disabled with no conflicts, including after a bulk action", async () => {
    const state = `${unit}-empty`;
    const app = await openUnit(state);
    const button = `id:${state}-continue`;
    expect(app.accessibility(button)).toMatchObject({ role: "button", name: "Continue", disabled: true });
    await app.press(`id:${state}-overwrite-all`);
    await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${state}:onConfirm`)).toBe(0);
  });

  test("resets all decisions when the owner supplies a new list while the dialog is open", async () => {
    const app = await openUnit(unit, {}, { refreshOnConfirm: "true" });
    await app.press(`id:${base}-overwrite-all`);
    await app.press(enter);
    expect(probeCount(app, `${base}:decisions:${JSON.stringify(allOverwrite)}`)).toBe(1);
    expect(app.texts()).toContain("publish-release");
    expect(app.texts()).not.toContain("review-changes");
    await app.press(enter);
    expect(probeCount(app, `${base}:onConfirm`)).toBe(2);
    expect(probeCount(app, `${base}:decisions:${JSON.stringify({ "publish-release": "skip", "write-tests": "skip" })}`)).toBe(1);
  });

  test("dismisses via the close button or backdrop without confirming", async () => {
    const app = await openUnit(unit);
    await app.press("label:Close");
    expect(app.shows(`id:${base}`)).toBe(false);
    expect(probeCount(app, `${base}:open:false`)).toBe(1);
    await app.press(`id:${base}-open`);
    await app.press(`id:${base}-backdrop`, { position: { x: 8, y: 8 } });
    expect(app.shows(`id:${base}`)).toBe(false);
    expect(probeCount(app, `${base}:open:false`)).toBe(2);
    expect(probeCount(app, `${base}:onConfirm`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(interaction.from);
      await play(app, interaction.steps);
      switch (interaction.id) {
        case `${unit}-picker-open`:
        case `${unit}-overwrite-picker-open`: {
          expect(app.accessibility(row)?.expanded).toBe(true);
          const option = app.accessibility("role:option[Overwrite]");
          expect(option).toMatchObject({ role: "option", name: "Overwrite" });
          expect(Boolean(option?.selected)).toBe(interaction.id === `${unit}-overwrite-picker-open`);
          expect(app.accessibility("role:listbox")?.role).toBe("listbox");
          expect(probeCount(app, `${base}:onConfirm`)).toBe(0);
          break;
        }
        case `${unit}-mixed`:
        case `${unit}-picker-keyboard`:
          expect(app.accessibility(row)?.expanded).toBe(false);
          expectConfirmation(app, mixed);
          break;
        case `${unit}-second-picker`:
          expectConfirmation(app, { "review-changes": "skip", "write-tests": "overwrite" });
          break;
        case `${unit}-overwrite-all`:
          expectConfirmation(app, allOverwrite);
          break;
        case `${unit}-cancel-reopen`:
          expect(probeCount(app, `${base}:open:false`)).toBe(1);
          expect(probeCount(app, `${base}:open:true`)).toBe(1);
          expectConfirmation(app, allSkip);
          break;
        case `${unit}-skip-all`:
          expectConfirmation(app, allSkip);
          break;
        case `${unit}-escape`:
          expect(app.shows(`id:${base}`)).toBe(false);
          expect(probeCount(app, `${base}:open:false`)).toBe(1);
          expect(probeCount(app, `${base}:onConfirm`)).toBe(0);
          break;
        case `${unit}-open-from-closed`:
          expect(app.shows(`id:${interaction.from}`)).toBe(true);
          expect(probeCount(app, `${interaction.from}:open:true`)).toBe(1);
          break;
      }
    });
  }

  for (const state of installConflictsDialogStates.filter(({ id }) => id.endsWith("-narrow") || id.endsWith("-rtl"))) {
    test(`${state.id} fits the window and puts the decision at the row's end`, async () => {
      const app = await openUnit(state.id, { width: state.width });
      await app.waitFor(`id:${state.id}-row-1-decision`);
      const popup = app.layout(`id:${state.id}`);
      const firstRow = app.layout(`id:${state.id}-row-1`);
      const decision = app.layout(`id:${state.id}-row-1-decision`);
      if (!popup || !firstRow || !decision) throw new Error("Missing conflict dialog layout");
      expect(popup.width <= state.width - 32).toBe(true);
      expect(state.direction === "rtl" ? decision.x === firstRow.x : decision.x + decision.width === firstRow.x + firstRow.width).toBe(true);
      expect(app.accessibility("role:dialog")?.name === "Skills already exist").toBe(state.locale === "en");
    });
  }
});

import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { ENTER_DELAY_MS, ENTER_DURATION_MS } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";
import { getMobileDeleteWorktreeDialogState, mobileDeleteWorktreeDialogStates, mobileDeleteWorktreeDialogUnit as unit } from "../../src/ui/mobile-delete-worktree-dialog.states";
import reactDark from "../../units/mobile-delete-worktree-dialog/react.dark.layout.json";
import reactLight from "../../units/mobile-delete-worktree-dialog/react.light.layout.json";
import interactions from "../../units/mobile-delete-worktree-dialog/interactions.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const reference = { light: reactLight, dark: reactDark };
const base = `${unit}-base`;
const selector = (id: string) => `id:${id}`;

async function openState(id: string, colorScheme: "light" | "dark" = "light", removalResult?: string, platform: "macos" | "ios" = "macos") {
  const { width, props } = getMobileDeleteWorktreeDialogState(id);
  const app = await openUnit(unit, { colorScheme, width: Math.min(width, 1024), platform, clock: {} }, { state: id, removalResult: removalResult ?? "" });
  if (props.open && props.worktree) {
    await app.waitFor(selector(id));
    await app.wait(ENTER_DELAY_MS + ENTER_DURATION_MS);
  }
  return app;
}

function expectChecked(app: App, id: string, checked: boolean) {
  expect(app.accessibility(selector(id))?.checked).toBe(String(checked));
}

function expectRemoval(app: App, id: string, options: { keepInProject: boolean; discardChanges: boolean; deleteLocalBranch: boolean; deleteRemoteBranch: boolean }) {
  const { props } = getMobileDeleteWorktreeDialogState(id);
  expect(probeCount(app, `${id}:remove`)).toBe(1);
  expect(probeCount(app, `${id}:remove:${JSON.stringify({
    project: props.project,
    worktree: props.worktree,
    sessionIds: props.linkedSessionIds,
    ...options,
    remoteName: props.worktreeStatus?.remoteName ?? undefined,
  })}`)).toBe(1);
}

describe("MobileDeleteWorktreeDialog", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`open states have the reference height, fill and text (${scheme})`, async () => {
      for (const { id, width, props } of mobileDeleteWorktreeDialogStates) {
        const app = await openState(id, scheme, undefined, "ios");
        expect(app.layout(selector(`${id}-frame`))?.width).toBe(width);
        const visible = props.open && props.worktree !== null;
        expect(app.shows(selector(id))).toBe(visible);
        const { nodes } = reference[scheme];
        const stateNodes = nodes.filter((node: { testID?: string | null }) => node.testID === id || node.testID?.startsWith(`${id}-`));
        expectReferenceBoxes(app, { nodes: stateNodes });
        if (visible && id !== base) {
          expectReferenceBoxes(app, {
            nodes: nodes.filter((node: { testID?: string | null }) =>
              node.testID === "panel-close" || node.testID === "panel-header" || node.testID === "panel-footer" || node.testID === `${base}-cancel`
            ).map((node: { testID: string }) => ({ ...node, testID: node.testID === `${base}-cancel` ? `${id}-cancel` : node.testID })),
          });
        }
        if (id === base) {
          expectReferenceBoxes(app, { nodes: nodes.filter((node: { testID?: string | null }) => node.testID?.startsWith("panel-")) });
          for (const node of nodes) if (node.text) expect(app.texts()).toContain(node.text);
        }
        if (id === `${unit}-rtl`) {
          expect(app.texts()).toContain("إزالة شجرة العمل");
          expect(app.layout(selector(`${id}-cancel`))?.x).toBeGreaterThan(app.layout(selector(`${id}-confirm`))?.x ?? 0);
        }
        if (id === `${unit}-path-only`) {
          expect(app.texts()).toContain("Remove the worktree “/fixture/worktrees/release”? This can’t be undone.");
        }
      }
    });
  }

  test("the sheet and all its controls have accessible names and roles", async () => {
    const app = await openState(base);
    expect(app.accessibility("role:dialog[Remove worktree]")?.role).toBe("dialog");
    for (const [id, role, name] of [
      ["panel-close", "button", "Close"],
      [`${base}-cancel`, "button", "Cancel"],
      [`${base}-confirm`, "button", "Remove"],
      [`${base}-keep`, "switch", "Keep sessions in the project"],
      [`${base}-local`, "switch", "Also delete local branch"],
      [`${base}-remote`, "switch", "Also delete remote branch"],
    ]) {
      expect(app.accessibility(selector(id))).toMatchObject({ role, name, disabled: false });
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openState(from);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step) await app.hover(selector(step.hover));
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
      }
      if (id.startsWith(`${unit}-opened`)) {
        expect(probeCount(app, `${from}:open`)).toBe(1);
        expectChecked(app, `${from}-keep`, false);
      } else if (id === `${unit}-keep-selected`) {
        expectChecked(app, `${from}-keep`, true);
        expect(app.texts()).toContain("2 attached session(s) will move to the project.");
      } else if (id === `${unit}-branches-selected`) {
        expectChecked(app, `${from}-local`, true);
        expectChecked(app, `${from}-remote`, true);
      } else if (id === `${unit}-cancel-hovered`) {
        expectReactBox({ id: `${from}-cancel`, hover: app.viewStyle(selector(`${from}-cancel`))?.backgroundColor ?? null }, {
          id: `${from}-cancel`, hover: referenceState(reactLight, `${from}-cancel`, "hover"),
        });
      } else {
        expect(probeCount(app, `${from}:onClose`)).toBe(1);
        expect(app.shows(selector(from))).toBe(false);
        expect(probeCount(app, `${from}:remove`)).toBe(id === `${unit}-confirmed` ? 1 : 0);
        expect(probeCount(app, `${from}:onDeleted`)).toBe(id === `${unit}-confirmed` ? 1 : 0);
      }
    });
  }

  test("options reset when cancelled and reopened", async () => {
    const app = await openState(base);
    await app.press(selector(`${base}-keep`));
    await app.press(selector(`${base}-local`));
    await app.press(selector(`${base}-remote`));
    await app.press(selector(`${base}-cancel`));
    await app.press(selector(`${base}-open`));
    for (const part of ["keep", "local", "remote"]) expectChecked(app, `${base}-${part}`, false);
    expect(app.texts()).toContain("2 attached session(s) will be archived.");
    expect(probeCount(app, `${base}:remove`)).toBe(0);
  });

  test("confirmation forwards the selected actions to the host once", async () => {
    const app = await openState(base);
    await app.press(selector(`${base}-keep`));
    await app.press(selector(`${base}-local`));
    await app.press(selector(`${base}-remote`));
    await app.press(selector(`${base}-confirm`));
    expectRemoval(app, base, { keepInProject: true, discardChanges: false, deleteLocalBranch: true, deleteRemoteBranch: true });
    expect(probeCount(app, `${base}:onClose`)).toBe(1);
    expect(probeCount(app, `${base}:onDeleted`)).toBe(1);
  });

  test("checking prevents confirmation and leaves Cancel available", async () => {
    const id = `${unit}-checking`;
    const app = await openState(id);
    expect(app.accessibility(selector(`${id}-confirm`))).toMatchObject({ name: "Remove", disabled: true });
    await expect(app.press(selector(`${id}-confirm`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${id}:remove`)).toBe(0);
    await app.press(selector(`${id}-cancel`));
    expect(probeCount(app, `${id}:onClose`)).toBe(1);
  });

  test("a missing upstream disables remote deletion and dirty changes are discarded only on confirmation", async () => {
    const id = `${unit}-dirty`;
    const app = await openState(id);
    expect(app.texts()).toContain("This worktree has uncommitted changes that will be lost.");
    expect(app.accessibility(selector(`${id}-remote`))).toMatchObject({ name: "Also delete remote branch", disabled: true });
    await expect(app.press(selector(`${id}-remote`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expectChecked(app, `${id}-remote`, false);
    expect(probeCount(app, `${id}:remove`)).toBe(0);
    await app.press(selector(`${id}-local`));
    await app.press(selector(`${id}-confirm`));
    expectRemoval(app, id, { keepInProject: false, discardChanges: true, deleteLocalBranch: true, deleteRemoteBranch: false });
  });

  test("a failed check offers Delete anyway and a failed removal does not announce completion", async () => {
    const id = `${unit}-failed`;
    const app = await openState(id, "light", "failed");
    expect(app.texts()).toContain("Couldn't check for uncommitted changes. They will be lost.");
    expect(app.accessibility(selector(`${id}-confirm`))?.name).toBe("Delete anyway");
    await app.press(selector(`${id}-confirm`));
    expectRemoval(app, id, { keepInProject: false, discardChanges: true, deleteLocalBranch: false, deleteRemoteBranch: false });
    expect(probeCount(app, `${id}:onClose`)).toBe(1);
    expect(probeCount(app, `${id}:onDeleted`)).toBe(0);
  });

  test("the backdrop dismisses, while a press in the sheet leaves it open", async () => {
    const app = await openState(base);
    await expect(app.press("id:panel-overlay", { position: { x: 640, y: 680 } })).rejects.toMatchObject({ code: "ERR_NSH_TEST_COVERED" });
    expect(probeCount(app, `${base}:onClose`)).toBe(0);
    await app.press("id:panel-overlay", { position: { x: 20, y: 20 } });
    expect(probeCount(app, `${base}:onClose`)).toBe(1);
    expect(probeCount(app, `${base}:remove`)).toBe(0);
  });
});

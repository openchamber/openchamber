import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { SPACE_APPLY_BRANCH, SPACE_APPLY_ID, spaceApplyDialogStates, spaceApplyState } from "../../src/ui/space-apply-dialog.states";
import interactions from "../../units/space-apply-dialog/interactions.json";
import reactDark from "../../units/space-apply-dialog/react.dark.layout.json";
import reactLight from "../../units/space-apply-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const prefix = "space-apply-dialog";
const base = `${prefix}-base`;
const ref = { light: reactLight, dark: reactDark };
const selector = (id: string, part?: string) => `id:${id}${part ? `-${part}` : ""}`;
const branchRequest = (branch = SPACE_APPLY_BRANCH, removeAfterwards = true) =>
  `apply:${SPACE_APPLY_ID}:${JSON.stringify({ as: "branch", branch, removeAfterwards })}`;
const changesRequest = `apply:${SPACE_APPLY_ID}:${JSON.stringify({ as: "changes", removeAfterwards: true })}`;

function openState(id: string, scheme: "light" | "dark" = "light") {
  const { width, height } = spaceApplyState(id);
  return openUnit(id, { width, height, colorScheme: scheme });
}

type Step = { waitFor: string } | { press: string } | { hover: string } | { key: string } | { type: string; text: string };

async function play(app: App, steps: readonly Step[]) {
  for (const step of steps) {
    if ("waitFor" in step) await app.waitFor(selector(step.waitFor));
    else if ("press" in step) await app.press(selector(step.press));
    else if ("hover" in step) await app.hover(selector(step.hover));
    else if ("type" in step) await app.type(selector(step.type), step.text);
    else await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase().replace("arrow", ""));
  }
}

async function run(name: string) {
  const interaction = interactions.find((item) => item.id === `${prefix}-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  const app = await openState(interaction.from);
  await play(app, interaction.steps);
  return { app, id: interaction.from };
}

describe("SpaceApplyDialog", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the dialog and controls match the reference height and fill (${scheme})`, async () => {
      const app = await openState(base, scheme);
      for (const part of ["", "summary", "branch", "branch-name", "changes", "remove", "cancel", "apply"]) {
        expect(ref[scheme].nodes.some((node: ReferenceNode) => node.testID === (part ? `${base}-${part}` : base))).toBe(true);
      }
      expectHeightsAndFills(app, ref[scheme]);
    });

    test(`Apply uses the reference hover fill (${scheme})`, async () => {
      const hover = interactions.find((item) => item.id === `${prefix}-hover-apply`);
      if (!hover) throw new Error("Missing hover interaction");
      const app = await openState(hover.from, scheme);
      await play(app, hover.steps);
      const expected = ref[scheme].nodes.find((node: ReferenceNode) => node.testID === `${base}-apply`);
      expect(expected?.states?.hover?.background).toBeDefined();
      expectReactBox({ id: `${base}-apply`, hover: app.viewStyle(selector(base, "apply"))?.backgroundColor ?? null }, {
        id: `${base}-apply`, hover: expected?.states?.hover?.background,
      });
    });
  }

  test("shows the reference copy and names each control for accessibility", async () => {
    const app = await openState(base);
    const texts = app.texts();
    for (const node of ref.light.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(app.accessibility('role:dialog[Apply changes from "Review notes"]')?.role).toBe("dialog");
    for (const [part, role, name] of [
      ["branch", "radio", "As a new branch"],
      ["changes", "radio", "As uncommitted changes"],
      ["remove", "checkbox", "Delete the space afterwards"],
      ["cancel", "button", "Cancel"],
      ["apply", "button", "Apply"],
    ]) expect(app.accessibility(selector(base, part))).toMatchObject({ role, name, disabled: false });
    expect(app.accessibility("label:Branch name")?.name).toBe("Branch name");
    expect(app.accessibility("label:Close")?.role).toBe("button");
    expect(app.value("label:Branch name")).toBe(SPACE_APPLY_BRANCH);
    expect(app.accessibility(selector(base, "branch"))?.checked).toBe("true");
    expect(app.accessibility(selector(base, "remove"))?.checked).toBe("true");
  });

  for (const state of spaceApplyDialogStates) {
    test(`mounts the expected popup and preview for ${state.id}`, async () => {
      const app = await openState(state.id);
      if (state.props.isMobile) await app.waitFor("id:panel-sheet");
      if (state.props.spaceId) await app.waitFor(selector(state.id, "apply"));
      expect(app.count(selector(state.props.isMobile ? "panel-sheet" : state.id))).toBe(state.props.spaceId ? 1 : 0);
      const read = state.props.previewRead;
      if (!state.props.spaceId || !read) return;
      expect(app.shows(selector(state.id, "loading"))).toBe(read.kind === "reading");
      expect(app.shows(selector(state.id, "summary"))).toBe(read.kind === "read");
      expect(app.shows(selector(state.id, "refusal"))).toBe(read.kind === "refused" || (
        state.props.initialAction?.kind === "refused" && !["invalid_branch", "branch_exists"].includes(state.props.initialAction.refusal.kind)
      ));
      if (read.kind === "read" && !read.preview.changedPaths) {
        expect(app.texts()).toContain("No changes yet");
        expect(app.count(selector(state.id, "branch"))).toBe(0);
        expect(app.count(selector(state.id, "remove"))).toBe(0);
      }
      if (state.props.agentWorking) {
        expect(app.texts()).toContain("The agent is still working, so the changes may be incomplete.");
        expect(app.accessibility(selector(state.id, "remove"))?.checked).toBe("false");
      }
      if (state.direction === "rtl") {
        expect(app.texts().some((text) => text.includes("مراجعة التعديلات"))).toBe(true);
        expect(app.layout(selector(state.id, "apply"))?.x).toBeLessThan(app.layout(selector(state.id, "cancel"))?.x ?? 0);
      }
    });
  }

  test("the summary, warnings, counts and paths remain distinct", async () => {
    const single = await openState(`${prefix}-single`);
    expect(single.texts()).toContain("1 file changed (879 B)");
    const warnings = await openState(`${prefix}-warnings`);
    expect(warnings.texts()).toContain("3 files changed (2.5 KB)");
    expect(warnings.texts()).toContain("Merge conflicts in these files:");
    expect(warnings.texts()).toContain("and 1 more");
    expect(warnings.shows(`id:${prefix}-warnings-nested-0`)).toBe(true);
    expect(warnings.shows(`id:${prefix}-warnings-unmerged-1`)).toBe(true);
    const partial = await openState(`${prefix}-part-thrown-away`);
    expect(partial.texts()).toContain("Before merging the branch, commit or delete these files:");
    expect(partial.texts()).toContain("src/config.ts");
  });

  test("pressing the changes radio disables the branch input; Enter selects it after Tab", async () => {
    for (const name of ["changes-pressed", "keyboard-changes"]) {
      const { app, id } = await run(name);
      expect(app.accessibility(selector(id, "changes"))?.checked).toBe("true");
      expect(app.accessibility(selector(id, "branch"))?.checked).toBe("false");
      expect(app.accessibility("label:Branch name")?.disabled).toBe(true);
      await expect(app.type("label:Branch name", "-ignored")).rejects.toMatchObject({ message: "the input `label:Branch name` is not editable" });
      await app.press(selector(id, "branch"));
      expect(app.accessibility("label:Branch name")?.disabled).toBe(false);
      expect(app.value("label:Branch name")).toBe(name === "keyboard-changes" ? `${SPACE_APPLY_BRANCH}-keyboard` : SPACE_APPLY_BRANCH);
    }
  });

  test("typing edits the branch without submitting it with Enter", async () => {
    const { app } = await run("branch-name-edited");
    expect(app.value("label:Branch name")).toBe(`${SPACE_APPLY_BRANCH}-new  `);
    expect(probeCount(app, branchRequest(`${SPACE_APPLY_BRANCH}-new`))).toBe(0);
    await app.press(selector(base, "apply"));
    expect(probeCount(app, branchRequest(`${SPACE_APPLY_BRANCH}-new`))).toBe(1);
  });

  test("a press or Space toggles deletion once; Enter leaves the checkbox alone", async () => {
    for (const name of ["keep-space", "keep-space-label", "keyboard-keep"]) {
      const { app, id } = await run(name);
      expect(app.accessibility(selector(id, "remove"))?.checked).toBe("false");
      await app.press(selector(id, "apply"));
      expect(probeCount(app, branchRequest(name === "keyboard-keep" ? `${SPACE_APPLY_BRANCH}-keyboard` : SPACE_APPLY_BRANCH, false))).toBe(1);
    }
  });

  test("no preview, empty preview, a blank branch and no new changes disable Apply", async () => {
    for (const name of ["loading", "empty", "blank-branch", "nothing-new", "read-error"]) {
      const id = `${prefix}-${name}`;
      const app = await openState(id);
      expect(app.enabled(selector(id, "apply"))).toBe(false);
      await expect(app.press(selector(id, "apply"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, branchRequest(name === "blank-branch" ? "" : SPACE_APPLY_BRANCH)) + probeCount(app, changesRequest)).toBe(0);
    }
    const { app, id } = await run("back-to-branch");
    expect(app.enabled(selector(id, "apply"))).toBe(true);
    expect(app.accessibility(selector(id, "branch"))?.checked).toBe("true");
  });

  test("a closed route disables changes, while an undecided preview still allows the option", async () => {
    const id = `${prefix}-closed-route`;
    const closed = await openState(id);
    expect(closed.enabled(selector(id, "changes"))).toBe(false);
    await expect(closed.press(selector(id, "changes"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(closed.accessibility(selector(id, "branch"))?.checked).toBe("true");
    const undecidedId = `${prefix}-preview-undecided`;
    const undecided = await openState(undecidedId);
    expect(undecided.enabled(selector(undecidedId, "changes"))).toBe(true);
    expect(undecided.texts()).toContain("Checking your files takes too long. Use a branch.");
  });

  test("Cancel, Escape, the dialog close button and the mobile close button dismiss once", async () => {
    for (const name of ["cancel-pressed", "dismissed-keyboard", "sheet-dismissed"]) {
      const { app, id } = await run(name);
      await app.waitFor(selector(name === "sheet-dismissed" ? "panel-sheet" : id), { state: "gone" });
      expect(probeCount(app, "close")).toBe(1);
    }
    const app = await openState(base);
    await app.press("label:Close");
    expect(probeCount(app, "close")).toBe(1);
    const backdrop = await openState(base);
    await backdrop.press(selector(base, "backdrop"), { position: { x: 20, y: 20 } });
    expect(probeCount(backdrop, "close")).toBe(1);
  });

  test("a pending apply blocks a second apply, Cancel and Escape", async () => {
    const { app, id } = await run("busy-after-apply");
    expect(probeCount(app, branchRequest())).toBe(1);
    expect(app.accessibility(selector(id, "apply"))?.name).toBe("Applying…");
    for (const part of ["apply", "cancel"]) await expect(app.press(selector(id, part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.press("label:Close");
    expect(probeCount(app, branchRequest())).toBe(1);
    expect(probeCount(app, "close")).toBe(0);
    expect(app.shows(selector(id))).toBe(true);
  });

  test("success submits the chosen request, reports the result and closes once", async () => {
    for (const [name, request, text] of [
      ["branch-applied", branchRequest(), "Applied as branch review-notes"],
      ["changes-applied", changesRequest, "Applied 1 file"],
      ["space-kept", changesRequest, "Applied 2 files"],
    ]) {
      const { app, id } = await run(name);
      await app.waitFor(selector(id), { state: "gone" });
      expect(probeCount(app, request)).toBe(1);
      expect(probeCount(app, "close")).toBe(1);
      expect(app.texts()).toContain(text);
      if (name === "space-kept") expect(app.texts()).toContain('Could not save the chats of "Review notes". The space was kept.');
    }
  });

  test("a rejected branch can be edited and retried; a closed changes route requires a second confirmation", async () => {
    const branch = await run("branch-error-cleared");
    expect(branch.app.shows(selector(branch.id, "branch-error"))).toBe(false);
    expect(probeCount(branch.app, branchRequest())).toBe(1);
    await branch.app.press(selector(branch.id, "apply"));
    expect(probeCount(branch.app, branchRequest(`${SPACE_APPLY_BRANCH}-fixed`))).toBe(1);
    const changes = await run("fell-back-to-branch");
    expect(probeCount(changes.app, changesRequest)).toBe(1);
    expect(probeCount(changes.app, branchRequest())).toBe(0);
    expect(changes.app.accessibility(selector(changes.id, "branch"))?.checked).toBe("true");
    expect(changes.app.enabled(selector(changes.id, "changes"))).toBe(false);
    await changes.app.press(selector(changes.id, "apply"));
    expect(probeCount(changes.app, branchRequest())).toBe(1);
  });

  test("Start refreshes on success, keeps a refusal on failure and cannot run twice while pending", async () => {
    const started = await run("start-refreshed");
    expect(probeCount(started.app, `start:${SPACE_APPLY_ID}`)).toBe(1);
    expect(probeCount(started.app, `reload:${SPACE_APPLY_ID}`)).toBe(1);
    expect(started.app.enabled(selector(started.id, "apply"))).toBe(true);
    const pending = await run("start-in-progress");
    expect(pending.app.accessibility(selector(pending.id, "start"))).toMatchObject({ role: "button", name: "Start", disabled: true });
    await expect(pending.app.press(selector(pending.id, "start"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(pending.app, `start:${SPACE_APPLY_ID}`)).toBe(1);
    const failed = await run("start-refused");
    expect(failed.app.texts()).toContain("Start Docker Desktop or Colima.");
    expect(failed.app.enabled(selector(failed.id, "start"))).toBe(true);
    expect(probeCount(failed.app, `start:${SPACE_APPLY_ID}`)).toBe(1);
    expect(probeCount(failed.app, `reload:${SPACE_APPLY_ID}`)).toBe(0);
    const gone = await openState(`${prefix}-gatekeeper-gone`);
    expect(gone.count(`id:${prefix}-gatekeeper-gone-start`)).toBe(0);
  });
});

import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { conflictDialogState, conflictDialogStates, conflictLoadError, promptLoadError } from "../../src/ui/conflict-dialog.states";
import interactions from "../../units/conflict-dialog/interactions.json";
import reactDark from "../../units/conflict-dialog/react.dark.layout.json";
import reactLight from "../../units/conflict-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const readyId = conflictDialogStates[0].id;
type ConflictReference = { nodes: (ReferenceNode & { text?: string | null })[] };
const ref = { light: reactLight, dark: reactDark };

function openState(id: string, colorScheme: "light" | "dark" = "light") {
  const { width, height } = conflictDialogState(id);
  return openUnit("conflict-dialog", { width, height, colorScheme }, { state: id });
}

function expectCalls(app: App, id: string, expected: string[]) {
  for (const name of ["open", "close", "abort", "clear", "navigate", "prompts", "draft", "valid-draft-directory", "input", "parts", "valid-prompt", "valid-parts"]) {
    expect({ name, count: probeCount(app, `${id}:${name}`) }).toEqual({ name, count: expected.includes(name) ? 1 : 0 });
  }
}

const newSession = ["close", "clear", "navigate", "prompts", "draft", "valid-draft-directory", "valid-prompt", "valid-parts"];
const callsByInteraction = new Map([
  ["conflict-dialog-opened", ["open"]],
  ["conflict-dialog-hover-new", []],
  ["conflict-dialog-aborted", ["abort", "close"]],
  ["conflict-dialog-continued-later", ["clear", "close"]],
  ["conflict-dialog-new-session", newSession],
  ["conflict-dialog-current-session", ["close", "clear", "navigate", "prompts", "input", "parts", "valid-prompt", "valid-parts"]],
  ["conflict-dialog-keyboard-session", newSession],
  ["conflict-dialog-escaped", ["close"]],
  ["conflict-dialog-prompt-rejected", ["prompts"]],
]);

describe("ConflictDialog", () => {
  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openState(interaction.from);
      for (const step of interaction.steps) {
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
      }
      if (interaction.id === "conflict-dialog-prompt-rejected") {
        expect(app.shows(`id:${interaction.from}`)).toBe(true);
        expect(app.texts()).toContain("Could not load magic prompts. Nothing was sent.");
        expect(app.texts()).toContain(promptLoadError);
      }
      expectCalls(app, interaction.from, callsByInteraction.get(interaction.id) ?? []);
    });
  }

  test("the modal and all of its controls have accessible names", async () => {
    const app = await openState(readyId);
    await app.waitFor(`id:${readyId}-head`);
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("Merge conflicts detected");
    expect(dialog?.description).toBe("Resolve the merge conflicts to continue.");
    for (const [part, label] of [
      ["new", "Resolve in new session"],
      ["current", "Resolve in current session"],
      ["later", "Continue later"],
      ["abort", "Abort Merge"],
    ]) {
      const control = app.accessibility(`id:${readyId}-${part}`);
      expect(control?.role).toBe("button");
      expect(control?.name).toBe(label);
    }
    expect(app.accessibility("label:Close")?.role).toBe("button");
    await app.press("label:Close");
    expectCalls(app, readyId, ["close"]);
  });

  test("clicking outside closes without aborting or clearing", async () => {
    const app = await openState(readyId);
    await app.press(`id:${readyId}-backdrop`, { position: { x: 8, y: 8 } });
    await app.waitFor(`id:${readyId}-trigger`);
    expectCalls(app, readyId, ["close"]);
  });

  for (const state of conflictDialogStates) {
    test(`renders ${state.id} and disables unavailable actions`, async () => {
      const app = await openState(state.id);
      const selector = (part: string) => `id:${state.id}-${part}`;
      if (!state.open) {
        await app.waitFor(selector("trigger"));
        expect(app.count(`id:${state.id}`)).toBe(0);
        return;
      }

      const loading = !!state.directory && state.load === "pending";
      const failed = !!state.directory && state.load === "error";
      const details = state.directory && state.load === "success" ? state.details : undefined;
      const files = details?.unmergedFiles ?? state.conflictFiles;
      await app.waitFor(selector(loading ? "loading" : failed ? "error" : "title"));
      if (details) await app.waitUntil(() => app.enabled(selector("new")));
      expect(app.shows(selector("loading"))).toBe(loading);
      expect(app.shows(selector("error"))).toBe(failed);
      if (failed) expect(app.texts()).toContain(`Failed to load conflict details: ${conflictLoadError}`);
      expect(app.shows(selector("head"))).toBe(Boolean(details?.headInfo));
      expect(app.shows(selector("files"))).toBe(files.length > 0);
      if (files.length > 0) expect(app.texts()).toContain(files[0]);
      if (!details) await expect(app.press(selector("new"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      if (!details || !state.activeSession) {
        await expect(app.press(selector("current"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      }
      if (state.direction === "rtl") {
        expect(app.accessibility(selector("new"))?.name).toBe("الحل في جلسة جديدة");
        expect(app.layout(selector("later"))!.x).toBeGreaterThan(app.layout(selector("abort"))!.x);
      }
      expectCalls(app, state.id, []);
    });
  }

  test("a rebase opens a draft for its repository and uses the rebase continuation command", async () => {
    const id = "conflict-dialog-narrow";
    const app = await openState(id);
    await app.waitFor(`id:${id}-head`);
    await app.press(`id:${id}-new`);
    await app.waitFor(`id:${id}-trigger`);
    expectCalls(app, id, newSession);
  });

  // The press handler reads the current session from the store when it runs
  // and again once the prompts have loaded: a switch in between cancels a
  // send to the session it left, never a new-session draft.
  function openSwitching() {
    const { width, height } = conflictDialogState(readyId);
    return openUnit("conflict-dialog", { width, height }, { state: readyId, switchSession: "during-prompts" });
  }

  test("a session switched while the prompts load sends nothing to the session it left", async () => {
    const app = await openSwitching();
    await app.waitFor(`id:${readyId}-head`);
    await app.press(`id:${readyId}-current`);
    await app.waitUntil(() => probeCount(app, `${readyId}:prompts`) === 1);
    expect(app.shows(`id:${readyId}`)).toBe(true);
    await app.press(`id:${readyId}-later`);
    await app.waitFor(`id:${readyId}-trigger`);
    expectCalls(app, readyId, ["prompts", "clear", "close"]);
  });

  test("a session switched while the prompts load still opens the new-session draft", async () => {
    const app = await openSwitching();
    await app.waitFor(`id:${readyId}-head`);
    await app.press(`id:${readyId}-new`);
    await app.waitFor(`id:${readyId}-trigger`);
    expectCalls(app, readyId, newSession);
  });

  test("can scroll to the abort action in a short window", async () => {
    const id = "conflict-dialog-short";
    const app = await openState(id);
    await app.waitFor(`id:${id}-head`);
    await app.scroll(`id:${id}`, 400);
    await app.press(`id:${id}-abort`);
    await app.waitFor(`id:${id}-trigger`);
    expectCalls(app, id, ["abort", "close"]);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`matches the React heights, fills and text in ${scheme}`, async () => {
      const { nodes }: ConflictReference = ref[scheme];
      for (const state of conflictDialogStates) {
        const matches = nodes.filter(({ testID }) => testID === state.id || testID?.startsWith(`${state.id}-`));
        if (state.id !== readyId && matches.length === 0) continue;
        const app = await openState(state.id, scheme);
        await app.waitFor(`id:${state.open ? state.id : `${state.id}-trigger`}`);
        if (state.directory && state.load === "success" && state.open) {
          await app.waitUntil(() => app.enabled(`id:${state.id}-new`));
        }
        expectHeightsAndFills(app, { nodes: matches });
        for (const node of matches) if (node.testID !== state.id && node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }
});

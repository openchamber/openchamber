import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { STASH_ENTRIES, stashesDialogState, stashesDialogStates } from "../../src/ui/stashes-dialog.states";
import interactions from "../../units/stashes-dialog/interactions.json";
import reactDark from "../../units/stashes-dialog/react.dark.layout.json";
import reactLight from "../../units/stashes-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = "stashes-dialog-base";
const row = (index: number, kind?: string, state = BASE) => `id:${state}-row-stash@{${index}}${kind ? `-${kind}` : ""}`;
const selector = (id: string) => `id:${id}`;

function openState(id = BASE, colorScheme: "light" | "dark" = "light") {
  const { width } = stashesDialogState(id);
  return openUnit("stashes-dialog", { colorScheme, width }, { state: id });
}

async function play(app: App, steps: typeof interactions[number]["steps"]) {
  for (const step of steps) {
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("type" in step && step.type) await app.type(selector(step.type), step.text);
  }
}

describe("StashesDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`open states have React's height, fill and text in ${scheme}`, async () => {
      expect(react.nodes.some((node: { testID: string | null }) => node.testID === BASE)).toBe(true);
      for (const { id } of stashesDialogStates) {
        const nodes = react.nodes.filter((node: { testID: string | null }) => node.testID === id || node.testID?.startsWith(`${id}-`));
        if (nodes.length === 0) continue;
        const app = await openState(id, scheme);
        for (const node of nodes) {
          await app.waitFor(selector(node.testID));
          expectReactBox({ id: node.testID, height: app.layout(selector(node.testID))?.height, fill: app.viewStyle(selector(node.testID))?.backgroundColor ?? null }, {
            id: node.testID, height: node.bounds.height, fill: node.background,
          });
          if (node.text && node.testID !== id) expect(app.texts()).toContain(node.text);
        }
      }
    });
  }

  test("dialog, fields and actions have accessible names and disabled states", async () => {
    const app = await openState();
    await app.waitFor(row(0));
    expect(app.accessibility("role:dialog[Stashes]")?.name).toBe("Stashes");
    for (const [id, label] of [["message", "Stash name"], ["search", "Search stashes"]]) {
      expect(app.accessibility(`label:${label}`)?.name).toBe(label);
      expect(app.value(selector(`${BASE}-${id}`))).toBe("");
    }
    expect(app.accessibility(selector(`${BASE}-create`))).toMatchObject({ role: "button", name: "Stash 3 files", disabled: false });
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close" });
    for (const [kind, name] of [["apply", "Apply"], ["pop", "Pop"], ["drop", "Drop"]]) {
      expect(app.accessibility(row(0, kind))).toMatchObject({ role: "button", name, disabled: false });
      expect(app.accessibility(row(1, kind))).toMatchObject({ role: "button", name, disabled: true });
      await expect(app.press(row(1, kind))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${kind}:`)).toBe(0);
    }
    expect(app.dialogs()).toEqual([]);
    await app.press("label:Close");
    await app.waitFor(selector(`${BASE}-open`));
    expect(probeCount(app, "close")).toBe(1);
  });

  test("each stash action sends the listed commit hash once, and Drop first confirms", async () => {
    const app = await openState();
    const [listed, , older] = STASH_ENTRIES;
    await app.waitFor(row(0));
    await app.press(row(0, "apply"));
    await app.waitUntil(() => probeCount(app, "changed:index") === 1 && app.enabled(row(0, "apply")));
    expect(probeCount(app, `apply:${listed.hash}`)).toBe(1);
    expect(probeCount(app, `apply:${listed.ref}`)).toBe(0);
    expect(app.shows(row(0))).toBe(true);

    await app.press(row(2, "pop"));
    await app.waitFor(row(2), { state: "gone" });
    await app.waitUntil(() => probeCount(app, "changed:index") === 2 && app.enabled(row(0, "drop")));
    expect(probeCount(app, `pop:${older.hash}`)).toBe(1);
    expect(probeCount(app, `pop:${older.ref}`)).toBe(0);

    app.onDialog(() => "Cancel");
    await app.press(row(0, "drop"));
    expect(probeCount(app, `drop:${listed.hash}`)).toBe(0);
    app.onDialog(() => "Drop");
    await app.press(row(0, "drop"));
    await app.waitUntil(() => probeCount(app, "changed:worktree") === 1);
    expect(app.texts()).not.toContain(listed.message);
    expect(app.accessibility(row(0, "drop"))?.disabled).toBe(true);
    expect(probeCount(app, `drop:${listed.hash}`)).toBe(1);
    expect(probeCount(app, `drop:${listed.ref}`)).toBe(0);
    expect(app.dialogs()).toHaveLength(2);
    for (const confirmation of app.dialogs()) {
      expect(confirmation).toMatchObject({ title: `Drop ${listed.message}?`, buttons: ["Cancel", "Drop"] });
    }
  });

  test("Drop shows its own busy state after confirmation and blocks further mutations", async () => {
    const state = "stashes-dialog-action-pending";
    const app = await openState(state);
    await app.waitFor(row(0, undefined, state));
    app.onDialog(() => "Drop");
    await app.press(row(0, "drop", state));
    await app.waitFor(row(0, "drop-busy", state));
    expect(app.accessibility(row(0, "drop", state))).toMatchObject({ busy: true, disabled: true });
    expect(probeCount(app, `drop:${STASH_ENTRIES[0].hash}`)).toBe(1);
    await expect(app.press(row(0, "apply", state))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `apply:${STASH_ENTRIES[0].hash}`)).toBe(0);
  });

  test("holding a touch action shows its tooltip without applying the stash", async () => {
    const app = await openUnit("stashes-dialog", { platform: "ios", width: 390, clock: {} });
    await app.waitFor(row(0, "apply"));
    await app.longPress(row(0, "apply"));
    await app.waitFor(row(0, "apply-tooltip"));
    expect(probeCount(app, `apply:${STASH_ENTRIES[0].hash}`)).toBe(0);
    await app.waitFor(row(0, "apply-tooltip"), { state: "gone", timeout: 2500 });
  });

  test("clean worktrees and missing directories cannot create stashes", async () => {
    for (const id of ["stashes-dialog-clean", "stashes-dialog-no-directory"]) {
      const app = await openState(id);
      await app.waitFor(selector(`${id}-create`));
      expect(app.accessibility(selector(`${id}-create`))?.disabled).toBe(true);
      expect(app.accessibility("label:Stash name")?.disabled).toBe(id === "stashes-dialog-clean");
      await expect(app.press(selector(`${id}-create`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, "create:")).toBe(0);
    }
  });

  test("list loading, empty, load error and count failure have separate results", async () => {
    for (const [id, part, text] of [
      ["loading", "loading", ""],
      ["empty", "empty", "No stashes yet."],
      ["load-error", "notice", "Git status unavailable."],
      ["counting", "row-stash@{0}", "Latest · 2 minutes ago · counting files..."],
      ["count-error", "row-stash@{0}", "Latest · 2 minutes ago · counting files..."],
    ]) {
      const state = `stashes-dialog-${id}`;
      const app = await openState(state);
      await app.waitFor(selector(`${state}-${part}`));
      if (text) expect(app.texts()).toContain(text);
    }
  });

  test("the narrow frame fits and the Arabic frame mirrors the form", async () => {
    const narrow = await openState("stashes-dialog-narrow");
    await narrow.waitFor("id:stashes-dialog-narrow");
    expect(narrow.layout("id:stashes-dialog-narrow")?.width).toBe(358);
    const rtl = await openState("stashes-dialog-rtl");
    await rtl.waitFor("id:stashes-dialog-rtl-row-stash@{2}");
    expect(rtl.texts()).not.toContain("Stashes");
    const create = rtl.layout("id:stashes-dialog-rtl-create");
    const message = rtl.layout("id:stashes-dialog-rtl-message");
    expect(create?.x).toBeLessThan(message?.x ?? 0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openState(from);
      await play(app, steps);
      if (id === "stashes-dialog-opened") expect(probeCount(app, "open")).toBe(1);
      if (id === "stashes-dialog-escaped") expect(probeCount(app, "close")).toBe(1);
      if (id === "stashes-dialog-filtered") {
        expect(app.shows(row(0))).toBe(false);
        expect(app.texts()).toContain("#1 · yesterday · 4 files");
      }
      if (id === "stashes-dialog-created-by-key") {
        expect(probeCount(app, "create:Keep draft")).toBe(1);
        await app.waitUntil(() => probeCount(app, "changed:index") === 1);
        expect(app.value(selector(`${from}-message`))).toBe("");
      }
      if (id === "stashes-dialog-applied" || id === "stashes-dialog-popped") {
        const apply = id === "stashes-dialog-applied";
        const kind = apply ? "apply" : "pop";
        const stash = STASH_ENTRIES[apply ? 0 : 2];
        expect(probeCount(app, `${kind}:${stash.hash}`)).toBe(1);
        expect(app.texts()).toContain(apply ? "Stash applied" : "Stash popped");
        await app.waitUntil(() => probeCount(app, "changed:index") === 1);
        expect(app.texts().includes(stash.message)).toBe(apply);
      }
      if (id === "stashes-dialog-creating") {
        expect(probeCount(app, "create:")).toBe(1);
        expect(app.enabled(selector(`${from}-create`))).toBe(false);
      }
      if (id === "stashes-dialog-applying" || id === "stashes-dialog-popping") {
        const kind = id === "stashes-dialog-applying" ? "apply" : "pop";
        expect(probeCount(app, `${kind}:${STASH_ENTRIES[0].hash}`)).toBe(1);
        expect(app.accessibility(row(0, kind, from))).toMatchObject({ busy: true, disabled: true });
      }
      if (id === "stashes-dialog-apply-error") {
        expect(app.texts()).toContain("Stash could not be restored.");
        await app.waitUntil(() => probeCount(app, "changed:index") === 1);
      }
      if (id === "stashes-dialog-create-error") {
        expect(app.texts()).toContain("Stash could not be created.");
        expect(probeCount(app, "changed:index")).toBe(0);
      }
      if (id === "stashes-dialog-create-no-changes") {
        expect(app.texts()).toContain("No local changes to stash");
        await app.waitUntil(() => probeCount(app, "changed:worktree") === 1);
      }
    });
  }
});

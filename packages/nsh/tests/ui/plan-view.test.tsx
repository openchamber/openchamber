import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";

import { PLAN_TARGET } from "../../src/ui/plan-view.states";
import reactDark from "../../units/plan-view/react.dark.layout.json";
import reactLight from "../../units/plan-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "plan-view";
const original = "# Plan A\n\nOriginal";

describe("PlanView", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`preview header matches React in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of ["plan", "plan-header", "plan-title", "plan-implement"]) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React node ${id}`);
        const native = app.layout(`id:${id}`);
        if (!native) throw new Error(`Missing native node ${id}`);
        expectReactBox({ id: expected?.testID, height: native.height }, { id: expected?.testID, height: expected.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
      expect(app.texts()).toContain("Original");
    });
  }

  test("opens a nonempty plan in preview without repeating its H1, and opens a heading-only plan in the editor", async () => {
    const preview = await openUnit(unit);
    expect(preview.shows("id:plan-preview")).toBe(true);
    expect(preview.shows("id:plan-editor")).toBe(false);
    expect(preview.texts().filter((text) => text === "Plan A")).toEqual(["Plan A"]);
    const empty = await openUnit("plan-view-empty");
    expect(empty.shows("id:empty-editor")).toBe(true);
    expect(empty.shows("id:empty-preview")).toBe(false);
    expect(empty.accessibility("id:empty-implement")).toMatchObject({ role: "button", name: "Implement", disabled: true });
  });

  test("words dragged over in the preview get Comment", async () => {
    const app = await openUnit(unit);
    await app.drag("text:Original", { x: -190 });
    await app.press("id:plan-comments-comment-button");
    await app.waitFor("id:plan-comments-comment-input");
  });

  test("adopts remote saves only while clean, and writes unsaved editor text once", async () => {
    const app = await openUnit("plan-view-editor", {}, { interactive: "true" });
    const read = async (raw: string) => {
      await app.press("id:editor-read");
      expect(probeCount(app, `editor:${JSON.stringify(raw)}`)).toBe(1);
    };
    await read(original);
    await app.press("id:agent-edit");
    await read("# Plan A\n\nAgent edit");
    await app.press("id:agent-edit");
    await read("# Plan A\n\n- [x] Agent edit");
    expect(app.storage().__probe__).not.toContain("save:");
    await app.press("id:agent-edit");
    await app.press("id:editor-write");
    await app.press("id:agent-edit");
    const edited = "# Plan A\n\nAgent edit\nMine";
    await read(edited);
    const write = `save:plan-fixture:A:${JSON.stringify(edited)}`;
    await app.waitUntil(() => probeCount(app, write) === 1);
    expect(app.storage().__probe__?.split("\n").filter((line) => line.startsWith("save:"))).toEqual([write]);
  });

  test("displays loading, load failure and save failure without hiding unsaved text", async () => {
    const loading = await openUnit("plan-view-loading");
    expect(loading.shows("id:loading-loading")).toBe(true);
    expect(loading.shows("id:loading-implement")).toBe(false);
    const loadError = await openUnit("plan-view-load-error");
    expect(loadError.shows("id:load-error-load-error")).toBe(true);
    expect(loadError.texts()).toContain("Could not load this plan");
    const saveError = await openUnit("plan-view-save-error", {}, { interactive: "true" });
    await saveError.press("id:editor-write");
    await saveError.waitFor("id:save-error-save-error");
    await saveError.press("id:editor-read");
    expect(probeCount(saveError, `editor:${JSON.stringify(`${original}\nMine`)}`)).toBe(1);
  });

  test("an editor held for moving a plan ignores edits", async () => {
    const app = await openUnit("plan-view-editor-held", {}, { interactive: "true" });
    await app.press("id:editor-write");
    await app.press("id:editor-read");
    expect(probeCount(app, `editor:${JSON.stringify(original)}`)).toBe(1);
    expect(app.storage().__probe__).not.toContain("save:");
  });

  test("Run on several models passes the saved plan and full content to isolated worktrees", async () => {
    const app = await openUnit(unit);
    const implement = "id:plan-implement";
    expect(app.accessibility(implement)).toMatchObject({ role: "button", name: "Implement", disabled: false });
    await app.press(implement);
    await app.press("id:plan-parallel");
    expect(probeCount(app, `parallel:${JSON.stringify({ plan: PLAN_TARGET, title: "Plan A", path: null, content: original, isolate: true })}`)).toBe(1);
    expect(probeCount(app, "navigate")).toBe(1);
  });

  test("on the phone the Implement menu offers only session and worktree destinations", async () => {
    const app = await openUnit("plan-view-phone", { width: 360, height: 640 });
    await app.press("id:phone-implement");
    expect(app.accessibility("id:phone-implement-session")?.name).toBe("Send to new session");
    expect(app.accessibility("id:phone-implement-worktree")?.name).toBe("Send to new worktree session");
    expect(app.shows("id:phone-parallel")).toBe(false);
  });

  test("Implement can run as a goal and Improve cannot", async () => {
    const app = await openUnit(unit);
    await app.press("id:toolbar-more");
    await app.press("role:menuitem[Improve]");
    await app.press("id:plan-improve-session");
    expect(app.shows("id:plan-send-cancel")).toBe(true);
    expect(app.shows("id:plan-send-goal")).toBe(false);
    await app.keyboard.press("escape");
    await app.press("id:plan-implement");
    await app.press("id:plan-implement-session");
    expect(app.shows("id:plan-send-goal")).toBe(true);
  });

  test("a narrow header shortens a long title instead of running it under Implement", async () => {
    const app = await openUnit("plan-view-translated-rtl");
    const title = app.layout("id:translated-rtl-title");
    const implement = app.layout("id:translated-rtl-implement");
    if (!title || !implement) throw new Error("The header is not drawn");
    const [left, right] = title.x < implement.x ? [title, implement] : [implement, title];
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
  });

  test("Improve in More starts its label where the entries with an icon do", async () => {
    const app = await openUnit(unit);
    await app.press("id:toolbar-more");
    const improve = app.layout("text:Improve");
    const copy = app.layout("text:Copy plan contents");
    if (!improve || !copy) throw new Error("More is not open");
    expect(improve.x).toBe(copy.x);
    expect(improve.height).toBe(copy.height);
  });

  test("the preview toggle keeps the body and a non-Git project disables the worktree action", async () => {
    const app = await openUnit("plan-view-no-git");
    expect(app.accessibility("id:no-git-mode")).toMatchObject({ role: "button", name: "Preview", pressed: "true" });
    await app.press("id:no-git-mode");
    expect(app.shows("id:no-git-editor")).toBe(true);
    await app.press("id:no-git-mode");
    expect(app.texts()).toContain("Original");
    await app.press("id:no-git-implement");
    expect(app.accessibility("id:no-git-implement-worktree")?.disabled).toBe(true);
    await expect(app.press("id:no-git-implement-worktree")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("a plan hidden and shown again keeps what was saved since it was first read", async () => {
    const app = await open("./plan-view-hidden-app.tsx", { platform: "macos", width: 700, height: 500 });
    await app.waitFor("text:Saved later");
    await app.host.send("toggle", null);
    await app.waitFor("text:hidden");
    await app.host.send("toggle", null);
    await app.waitFor("text:shown");
    expect(app.texts()).toContain("Saved later");
    expect(app.texts()).not.toContain("First read");
  });
});

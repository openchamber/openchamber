import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { getFirstChangedModifiedLineFromPatch } from "@/components/views/diffPatchUtils";

import { DIFF_ERROR } from "../../src/ui/diff-view.states";
import reactDark from "../../units/diff-view/react.dark.layout.json";
import reactLight from "../../units/diff-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "diff-view";

describe("DiffView", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`working-tree layout matches React in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of ["working", "working-sidebar", "working-expand-all"]) {
        const react = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!react) throw new Error(`Missing React node ${id}`);
        const native = app.layout(`id:${id}`);
        if (!native) throw new Error(`Missing native node ${id}`);
        expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: react.background });
      }
      expect(app.texts()).toContain("2 files changed");
    });
  }

  test("an unsupported GitHub PR has its own message and no retry", async () => {
    const app = await openUnit("diff-view-pr-unavailable");
    expect(app.texts().join(" ")).toContain("GitHub doesn't serve pull request diffs");
    expect(app.texts().join(" ")).not.toContain("does not offer change request walkthroughs");
    expect(app.shows("id:pr-unavailable-retry")).toBe(false);
    expect(app.shows("id:pr-unavailable-walkthrough")).toBe(false);
  });

  test("working-tree status distinguishes empty, loading and missing directory", async () => {
    const missing = await openUnit("diff-view-missing-directory");
    expect(missing.texts()).toContain("Select a session directory to view diffs");
    const loading = await openUnit("diff-view-loading-repository");
    expect(loading.texts()).toContain("Loading repository status...");
    const clean = await openUnit("diff-view-working-clean");
    expect(clean.texts()).toContain("Working tree clean, no changes to display");
  });

  test("comparison errors retry only their own operation", async () => {
    for (const id of ["pr-error", "commit-error", "branch-error", "turn-error"]) {
      const app = await openUnit(`diff-view-${id}`);
      expect(app.texts()).toContain(DIFF_ERROR);
      const retry = `id:${id}-retry`;
      expect(app.accessibility(retry)).toMatchObject({ role: "button", name: "Retry", disabled: false });
      await app.press(retry);
      expect(probeCount(app, `retry:${id}`)).toBe(1);
    }
  });

  test("the sidebar opens the selected file and the toolbar toggles every file", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:working-expand-all")).toMatchObject({ role: "button", name: "Expand all", disabled: false });
    await app.press("id:working-files-file-src/other.ts");
    expect(probeCount(app, "select:src/other.ts")).toBe(1);
    expect(probeCount(app, "expand:src/other.ts:true")).toBe(1);
    expect(app.accessibility("id:working-expand-all")?.name).toBe("Collapse all");
    await app.press("id:working-expand-all");
    expect(probeCount(app, "expand-all:false")).toBe(1);
    await app.press("id:working-expand-all");
    expect(probeCount(app, "expand-all:true")).toBe(1);
  });

  test("filtering reviewed files shows the empty filtered state without clearing review", async () => {
    const app = await openUnit("diff-view-reviewed");
    expect(app.shows("id:reviewed-sidebar")).toBe(true);
    await app.press("id:reviewed-unreviewed");
    expect(app.shows("id:reviewed-expand-all")).toBe(false);
    expect(app.shows("id:reviewed-state")).toBe(true);
    await app.press("id:reviewed-unreviewed");
    expect(app.shows("id:reviewed-sidebar")).toBe(true);
    expect(app.texts()).toContain("2/2");
  });

  test("the first modified line targets added text, the following line for a deletion, and no binary line", () => {
    expect(getFirstChangedModifiedLineFromPatch("@@ -56,10 +56,11 @@\n unchanged 58\n unchanged 59\n unchanged 60\n+changed 61\n unchanged 62")).toBe(59);
    expect(getFirstChangedModifiedLineFromPatch("@@ -10,4 +10,3 @@\n context\n-removed\n after")).toBe(11);
    expect(getFirstChangedModifiedLineFromPatch("Binary files a/image.png and b/image.png differ")).toBeNull();
  });
});

import { describe, expect, open, test } from "nsh/test";
import type { App, WorkCounts } from "nsh/test";

import { ROWS, RUNS_KEY } from "./binding-keys";

const openApp = () => open("./binding-app.tsx", { platform: "macos", width: 1280, height: 4000 });

const runs = (app: App): Record<string, number> => JSON.parse(app.storage()[RUNS_KEY] ?? "{}");

const pins = (app: App): string[] => (app.storage().__pins__ ?? "").split("\n").filter(Boolean);

function changed(before: Record<string, number>, after: Record<string, number>): string[] {
  return Object.keys(after)
    .filter((name) => (after[name] ?? 0) !== (before[name] ?? 0))
    .sort();
}

function work(before: WorkCounts, after: WorkCounts) {
  return { commits: after.commits - before.commits, mountItems: after.mountItems - before.mountItems, textMeasures: after.textMeasures - before.textMeasures };
}

async function step(app: App, button: string) {
  const runsBefore = runs(app);
  const workBefore = app.workCounts();
  await app.press(`id:${button}`);
  const reran = changed(runsBefore, runs(app));
  const cost = work(workBefore, app.workCounts());
  console.log(`state binding ${button}: reran ${reran.length} bindings [${reran.join(", ")}], ${JSON.stringify(cost)}`);
  return { reran, cost };
}

const naive = Array.from({ length: 5 }, (_, index) => `naive-${index}`);

describe("store bindings", () => {
  test("every binding runs once on mount", async () => {
    const app = await openApp();
    const first = runs(app);
    expect(Object.keys(first).length).toBe(ROWS + naive.length + 7);
    expect(Object.values(first).every((count) => count === 1)).toBe(true);
    expect(app.texts()).toContain("Item 7");
    expect(app.texts()).toContain("Done: 0");
    expect(app.texts()).toContain(String(ROWS));
  });

  test("a change re-runs only the bindings of the slice it changed", async () => {
    const app = await openApp();
    const renamed = await step(app, "rename-7");
    expect(renamed.reran).toEqual(["done-ids-plain", "row-7", ...naive].sort());
    expect(app.texts()).toContain("Renamed");

    const toggled = await step(app, "toggle-3");
    expect(toggled.reran).toEqual(["done", "done-ids", "done-ids-plain", "done-label", ...naive].sort());
    expect(app.texts()).toContain("Done: 1");

    const touched = await step(app, "touch");
    expect(touched.reran).toEqual(["done-ids-plain", ...naive].sort());
  });

  test("a scoped binding follows its store and releases the one it left", async () => {
    const app = await openApp();
    expect(app.texts()).toContain("Title of /a");
    expect(pins(app)).toEqual(["pin:/a"]);

    const moved = await step(app, "dir-b");
    expect(moved.reran).toEqual(["title"]);
    expect(app.texts()).toContain("Title of /b");
    expect(pins(app)).toEqual(["pin:/a", "unpin:/a", "pin:/b"]);

    const left = await step(app, "rename-a");
    expect(left.reran).toEqual([]);

    const current = await step(app, "rename-b");
    expect(current.reran).toEqual(["title"]);
    expect(app.texts()).toContain("B renamed");

    await step(app, "dir-none");
    expect(pins(app)).toEqual(["pin:/a", "unpin:/a", "pin:/b", "unpin:/b"]);
    expect(app.texts()).not.toContain("B renamed");
  });

  test("a packages/ui selector hook runs unchanged as a reactive function", async () => {
    const app = await openApp();
    expect(app.texts()).toContain("avatar:cat");
    const other = await step(app, "pick-b");
    expect(other.reran).toEqual([]);
    const own = await step(app, "pick-a");
    expect(own.reran).toEqual(["avatar"]);
    expect(app.texts()).toContain("avatar:bear");
  });

  test("a hook built on React's memo hooks follows the signals it reads", async () => {
    const app = await openApp();
    expect(app.texts()).toContain("p0 sessions:1");
    await app.press("id:two-sessions");
    expect(app.texts()).toContain("p0 sessions:2");
  });

  test("a runtime switch re-runs the bindings that read the runtime", async () => {
    const app = await openApp();
    expect(app.texts()).toContain("url:default");
    const switched = await step(app, "runtime-b");
    expect(switched.reran).toEqual(["runtime"]);
    expect(app.texts()).toContain("runtime-b");
  });
});

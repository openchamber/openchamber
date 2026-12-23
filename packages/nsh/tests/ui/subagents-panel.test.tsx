import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/subagents-panel/react.dark.layout.json";
import reactLight from "../../units/subagents-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "subagents-panel";

describe("SubagentsPanel", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the ${scheme} rows and summary match React`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of ["mixed", "mixed-scan", "mixed-review", "mixed-summary"]) {
        const react = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!react) throw new Error(`Missing React node ${id}`);
        const native = app.layout(`id:${id}`);
        if (!native) throw new Error(`Missing native node ${id}`);
        expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: react.background });
      }
      expect(app.texts()).toContain("1/2 finished");
      expect(app.texts()).toContain("$0.125");
    });
  }

  test("an empty session and an unavailable current session both show the empty message", async () => {
    for (const variant of ["empty", "no-session"]) {
      const app = await openUnit(`subagents-panel-${variant}`);
      expect(app.texts()).toContain("This session has no subagents.");
      expect(app.shows(`id:${variant}-summary`)).toBe(false);
    }
  });

  test("a request opens its row, and the user can close and reopen it", async () => {
    const app = await openUnit("subagents-panel-both-requests");
    const row = "id:both-requests-review";
    expect(app.accessibility(row)).toMatchObject({ role: "button", expanded: true, disabled: false });
    expect(app.shows("id:both-requests-review-requests")).toBe(true);
    await app.press(row);
    expect(app.accessibility(row)?.expanded).toBe(false);
    expect(app.shows("id:both-requests-review-requests")).toBe(false);
    await app.press(row);
    expect(app.accessibility(row)?.expanded).toBe(true);
    expect(app.texts()).toContain("Choose a test");
  });

  test("task expansion is independent of row expansion and open passes the exact child", async () => {
    const app = await openUnit(unit);
    await app.press("id:mixed-review");
    expect(app.texts()).toContain("Found one issue.");
    const task = "id:mixed-review-task-toggle";
    expect(app.accessibility(task)).toMatchObject({ role: "button", name: "Task", expanded: false, disabled: false });
    await app.press(task);
    expect(app.accessibility(task)?.expanded).toBe(true);
    expect(app.texts()).toContain("Review how sign-in handles an expired session.");
    expect(app.accessibility("id:mixed-review-open")).toMatchObject({ role: "button", name: "Open session", disabled: false });
    await app.press("id:mixed-review-open");
    expect(probeCount(app, "open:review:Review sign-in:/project")).toBe(1);
    expect(app.accessibility("id:mixed-review")?.expanded).toBe(true);
    await app.press("id:mixed-review");
    await app.press("id:mixed-review");
    expect(app.accessibility(task)?.expanded).toBe(false);
  });

  test("a running child can have no report or task, and a missing directory removes Open session", async () => {
    const app = await openUnit(unit);
    await app.press("id:mixed-scan");
    expect(app.texts()).toContain("No report yet.");
    expect(app.shows("id:mixed-scan-task-toggle")).toBe(false);
    const missingDirectory = await openUnit("subagents-panel-directoryless");
    await missingDirectory.press("id:directoryless-review");
    expect(missingDirectory.shows("id:directoryless-review-details")).toBe(true);
    expect(missingDirectory.shows("id:directoryless-review-open")).toBe(false);
  });

  test("a failure report remains visible when expanded", async () => {
    const app = await openUnit("subagents-panel-failed-report");
    await app.press("id:failed-report-failure");
    expect(app.texts()).toContain("Fixture missing.");
    expect(app.shows("id:failed-report-failure-task-toggle")).toBe(false);
    expect(app.texts()).toContain("1/1 finished");
  });
});

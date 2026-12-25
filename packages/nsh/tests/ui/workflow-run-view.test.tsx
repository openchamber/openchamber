import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/workflow-run-view/react.dark.layout.json";
import reactLight from "../../units/workflow-run-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "workflow-run-view";
const open = (state: string) => openUnit(unit, {}, { state });
const id = (name: string) => `id:run-view-${name}`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the workflow panel's reference height and fill match, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const node = reference.nodes.find((entry: { testID: string | null }) => entry.testID === "run-view");
    expect(node).toBeDefined();
    expectReactBox({ id: node?.testID, height: app.layout("id:run-view")?.height }, { id: node?.testID, height: node?.bounds.height });
    expectReactBox({ id: "run-view", fill: app.viewStyle("id:run-view")?.backgroundColor ?? null }, {
      id: "run-view", fill: node?.background,
    });
  });
}

describe("WorkflowRunView", () => {
  test("an open run starts at Progress, loads detail only when wanted, and has a live column when wide", async () => {
    const app = await open("running");
    expect(app.count(id("live"))).toBe(1);
    expect(app.count(id("more"))).toBe(0);
    expect(app.accessibility(id("progress"))?.selected).toBe(true);
    expect(probeCount(app, "detail:run-fixture:/repo:false")).toBe(1);
    await app.press(id("script"));
    expect(app.accessibility(id("script"))?.selected).toBe(true);
    expect(app.count(id("live"))).toBe(0);
    expect(probeCount(app, "detail:run-fixture:/repo:true")).toBe(1);
  });

  test("completed starts at Result and Run again receives its current detail", async () => {
    const app = await open("completed-text");
    expect(app.accessibility(id("result"))?.selected).toBe(true);
    expect(app.texts()).toContain("Release notes saved to the draft.");
    await app.press(id("again"));
    expect(probeCount(app, "again:run-fixture:run-fixture")).toBe(1);
  });

  test("awaiting approval exposes both named actions and disables them while the request is pending", async () => {
    const app = await open("approval-pending");
    const approve = app.accessibility(id("approve"));
    expect({ role: approve?.role, label: approve?.label }).toEqual({ role: "button", label: "Run workflow" });
    await app.press(id("approve"));
    expect(probeCount(app, "action:run-fixture:approve")).toBe(1);
    expect(app.enabled(id("approve"))).toBe(false);
    expect(app.enabled(id("decline"))).toBe(false);
  });

  test("waiting can stop and a resumable failure can resume, unlike a legacy failure", async () => {
    const waiting = await open("waiting");
    await waiting.press(id("stop"));
    expect(probeCount(waiting, "action:run-fixture:stop")).toBe(1);
    const failed = await open("failed");
    await failed.press(id("resume"));
    expect(probeCount(failed, "action:run-fixture:resume")).toBe(1);
    const legacy = await open("failed-v1");
    expect(legacy.count(id("resume"))).toBe(0);
    expect(legacy.enabled(id("again"))).toBe(true);
  });

  test("a different owner appears in the header when wide and in the menu when narrow", async () => {
    const wide = await open("owner-wide");
    await wide.press(id("owner"));
    expect(probeCount(wide, "owner:owner:run-fixture:/repo")).toBe(1);
    expect(probeCount(wide, "select:owner:/repo")).toBe(1);
    const narrow = await open("owner-narrow");
    expect(narrow.count(id("owner"))).toBe(0);
    await narrow.press(id("more"));
    await narrow.press(id("owner-menu"));
    expect(probeCount(narrow, "owner:owner:run-fixture:/repo")).toBe(1);
  });

  const reachesMenu = async (app: Awaited<ReturnType<typeof open>>) => {
    const header = app.layout(id("header"));
    const more = app.layout(id("more"));
    expect(more?.width ?? 0).toBeGreaterThan(0);
    expect((more?.x ?? Infinity) + (more?.width ?? 0)).toBeLessThanOrEqual((header?.x ?? 0) + (header?.width ?? 0));
    await app.press(id("more"));
    await app.press(id("delete"));
    await app.press(id("confirm-action"));
    expect(probeCount(app, "delete:run-fixture")).toBe(1);
  };

  test("a phone header without room drops the action's label and keeps the menu inside", async () => {
    const app = await open("measured-phone");
    await app.waitFor("text:Run again", { state: "gone" });
    expect(app.accessibility(id("again"))?.label).toBe("Run again");
    await reachesMenu(app);
  });

  test("a wide header short of room drops the view labels first and keeps the action's", async () => {
    const app = await open("measured-wide");
    await app.waitFor("text:Progress", { state: "gone" });
    expect(app.texts()).toContain("Run again");
    await reachesMenu(app);
  });

  test("a header with room keeps every label", async () => {
    const app = await open("completed-text");
    expect(app.texts()).toContain("Run again");
    expect(app.texts()).toContain("Progress");
  });

  test("deleting waits for a confirmation, and Escape leaves the run intact", async () => {
    const app = await open("completed-json");
    await app.press(id("more"));
    await app.press(id("delete"));
    expect(probeCount(app, "delete:run-fixture")).toBe(0);
    await app.keyboard.press("escape");
    expect(probeCount(app, "delete:run-fixture")).toBe(0);
    await app.press(id("more"));
    await app.press(id("delete"));
    await app.press(id("confirm-action"));
    expect(probeCount(app, "delete:run-fixture")).toBe(1);
  });
});

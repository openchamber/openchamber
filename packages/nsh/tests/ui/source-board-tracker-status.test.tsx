import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { jiraSite, statusOrder, trackerStatusFixtures } from "../../src/ui/source-board-tracker-status.states";
import reactDark from "../../units/source-board-tracker-status/react.dark.layout.json";
import reactLight from "../../units/source-board-tracker-status/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("source-board-tracker-status");

describe("SourceBoardTrackerStatus", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every workflow pill matches the populated React fixture in ${scheme}`, async () => {
      const app = await openUnit("source-board-tracker-status", { colorScheme: scheme });
      await app.waitFor("id:tracker-linear-status");
      for (const { id, item } of trackerStatusFixtures) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!item.state?.name) {
          expect(expected).toBeUndefined();
          expect(app.shows(`id:${id}`)).toBe(false);
        } else {
          if (!expected) throw new Error(`Missing React workflow fixture ${id}`);
          expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("reads and writes the extension item's own site, and refreshes after success", async () => {
    const app = await open();
    await app.waitFor("id:tracker-jira-status");
    expect(probeCount(app, `read:tracker-jira:ext-jira:team-eng:${jiraSite}`)).toBe(1);
    await app.press("id:tracker-jira-status");
    await app.press("id:tracker-jira-state-s-done");
    expect(probeCount(app, `write:tracker-jira:ext-jira:${JSON.stringify({ id: "uuid-1", stateId: "s-done", instance: jiraSite })}`)).toBe(1);
    expect(probeCount(app, "changed:tracker-jira")).toBe(1);
  });

  test("Linear updates without a site, and selecting the current state does not write", async () => {
    const app = await open();
    const status = "id:tracker-linear-status";
    await app.waitFor(status);
    expect(app.accessibility(status)?.name).toBe("Status: In Progress. Change it");
    expect(probeCount(app, "read:tracker-linear:linear:team-eng:")).toBe(1);
    await app.press(status);
    const selected = "id:tracker-linear-state-s-progress";
    expect(app.accessibility(selected)?.role).toBe("menuitemradio");
    expect(app.accessibility(selected)?.checked).toBe("true");
    await app.press(selected);
    expect(probeCount(app, 'write:tracker-linear:linear:{"id":"uuid-1","stateId":"s-progress"}')).toBe(0);
    await app.press(status);
    await app.press("id:tracker-linear-state-s-done");
    expect(probeCount(app, 'write:tracker-linear:linear:{"id":"uuid-1","stateId":"s-done"}')).toBe(1);
    expect(probeCount(app, "changed:tracker-linear")).toBe(1);
  });

  test("orders states by category, position and name with unknown categories last", async () => {
    const app = await open();
    await app.waitFor("id:tracker-linear-status");
    await app.press("id:tracker-linear-status");
    const ys = statusOrder.map((id) => app.layout(`id:tracker-linear-state-${id}`)?.y ?? Number.NaN);
    for (let index = 1; index < ys.length; index++) expect(ys[index]).toBeGreaterThan(ys[index - 1]);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:tracker-linear-state-s-progress"));
  });

  test("no site, missing authorization data and an unfinished read keep the pill read-only", async () => {
    const app = await open();
    await app.waitFor("id:tracker-linear-status");
    expect(probeCount(app, "read:tracker-unscoped:ext-jira:team-eng:")).toBe(0);
    for (const id of ["unscoped", "readonly", "no-api", "empty-states", "disconnected", "loading", "no-container", "no-id"]) {
      expect(app.shows(`id:tracker-${id}`)).toBe(true);
      expect(app.shows(`id:tracker-${id}-status`)).toBe(false);
    }
  });

  test("a pending status update disables the trigger and a failed update keeps the old state", async () => {
    const app = await open();
    await app.waitFor("id:tracker-writing-status");
    await app.press("id:tracker-writing-status");
    await app.press("id:tracker-writing-state-s-done");
    expect(app.enabled("id:tracker-writing-status")).toBe(false);
    expect(probeCount(app, "changed:tracker-writing")).toBe(0);
    await app.press("id:tracker-refused-status");
    await app.press("id:tracker-refused-state-s-done");
    expect(app.texts()).toContain("Could not update issue status");
    expect(app.accessibility("id:tracker-refused-status")?.name).toBe("Status: In Progress. Change it");
    expect(probeCount(app, "changed:tracker-refused")).toBe(0);
    await app.press("id:tracker-error-status");
    await app.press("id:tracker-error-state-s-done");
    expect(app.texts()).toContain("Workflow could not be saved");
    expect(probeCount(app, "changed:tracker-error")).toBe(0);
  });
});

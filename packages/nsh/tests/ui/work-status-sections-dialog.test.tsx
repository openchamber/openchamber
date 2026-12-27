import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/work-status-sections-dialog/react.dark.layout.json";
import reactLight from "../../units/work-status-sections-dialog/react.light.layout.json";
import { WORK_STATUS_SECTIONS_DIALOG_ID, WORK_STATUS_SECTIONS_FRAME } from "../../src/ui/work-status-sections-dialog.states";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = WORK_STATUS_SECTIONS_DIALOG_ID;
const frame = { width: WORK_STATUS_SECTIONS_FRAME.width, height: WORK_STATUS_SECTIONS_FRAME.height };
const listed = ["session", "repository", "usage", "contextSources", "telemetry", "subagents", "mcp", "pinned"];

function order(app: Awaited<ReturnType<typeof openUnit>>): string[] {
  return listed
    .map((id) => ({ id, y: app.layout(`id:${ID}-row-${id}`)?.y ?? Number.NaN }))
    .filter((row) => !Number.isNaN(row.y))
    .sort((a, b) => a.y - b.y)
    .map((row) => row.id);
}

describe("WorkStatusSectionsDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("work-status-sections-dialog", { ...frame, colorScheme: scheme });
      expectHeightsAndFills(app, react);
    });
  }

  test("lists the available sections in the stored order, unavailable ones left out", async () => {
    const app = await openUnit("work-status-sections-dialog", frame);
    expect(order(app)).toEqual(listed);
    expect(app.count(`id:${ID}-row-workflows`)).toBe(0);
    expect(app.count(`id:${ID}-row-tasks`)).toBe(0);
  });

  test("a hidden section offers Show all, which shows every section", async () => {
    const app = await openUnit("work-status-sections-dialog", frame);
    expect(app.shows(`id:${ID}-footer`)).toBe(true);
    expect(app.texts()).not.toContain("The panel will appear empty.");
    await app.press(`id:${ID}-show-all`);
    await app.waitFor(`id:${ID}-footer`, { state: "gone" });
  });

  test("a visibility toggle keeps the order", async () => {
    const app = await openUnit("work-status-sections-dialog", frame);
    const before = order(app);
    await app.press("label:Project");
    expect(order(app)).toEqual(before);
    expect(app.accessibility("label:Project")?.checked).toBe("false");
  });

  test("hiding every section warns that the panel will be empty", async () => {
    const app = await openUnit("work-status-sections-dialog", frame);
    for (const label of ["Session", "Project", "Usage", "Context sources", "Turn stats", "Subagents", "MCP", "Pinned messages"]) {
      if (app.accessibility(`label:${label}`)?.checked === "true") await app.press(`label:${label}`);
    }
    expect(app.texts()).toContain("The panel will appear empty.");
  });

  test("dragging a handle moves its section once, on drop", async () => {
    const app = await openUnit("work-status-sections-dialog", frame);
    const row = app.layout(`id:${ID}-row-session`);
    if (!row) throw new Error("session row missing");
    await app.drag(`id:${ID}-handle-session`, { x: 0, y: row.height * 2 });
    expect(order(app).slice(0, 3)).toEqual(["repository", "usage", "session"]);
    expect(probeCount(app, "onOpenChange:false")).toBe(0);
  });

  test("Space picks a section up, the arrows move it, Space drops it, Escape cancels without closing", async () => {
    const app = await openUnit("work-status-sections-dialog", frame);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.keyboard.press("down");
    await app.keyboard.press("space");
    expect(order(app).slice(0, 2)).toEqual(["repository", "session"]);
    await app.keyboard.press("space");
    await app.keyboard.press("down");
    await app.keyboard.press("escape");
    expect(order(app).slice(0, 2)).toEqual(["repository", "session"]);
    expect(probeCount(app, "onOpenChange:false")).toBe(0);
  });

  test("every handle is named for its section", async () => {
    const app = await openUnit("work-status-sections-dialog", frame);
    const handle = app.accessibility(`id:${ID}-handle-session`);
    expect({ role: handle?.role, label: handle?.label }).toEqual({ role: "button", label: "Drag Session to reorder" });
  });

  test("in a window lower than the list, scrolling reaches the last section and Show all", async () => {
    const app = await openUnit("work-status-sections-dialog", { platform: "ios", width: 844, height: 390 });
    const popup = app.layout(`id:${ID}`);
    if (!popup) throw new Error("popup missing");
    const bottom = popup.y + popup.height;
    expect(bottom).toBeLessThanOrEqual(390);
    expect(app.layout(`id:${ID}-show-all`)?.y ?? 0).toBeGreaterThan(bottom);
    await app.scroll(`id:${ID}-list`, 1000);
    const last = app.layout(`id:${ID}-row-pinned`);
    const showAll = app.layout(`id:${ID}-show-all`);
    expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(showAll?.y ?? 0);
    expect((showAll?.y ?? 0) + (showAll?.height ?? 0)).toBeLessThanOrEqual(bottom);
    await app.press(`id:${ID}-show-all`);
    await app.waitFor(`id:${ID}-footer`, { state: "gone" });
  });
});

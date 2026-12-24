import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/work-status-primitives/react.dark.layout.json";
import reactLight from "../../units/work-status-primitives/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "work-status-primitives";

describe("WorkStatusPrimitives", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part React tags has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      let compared = 0;
      for (const node of react.nodes) {
        if (!node.testID?.startsWith("wsp-")) continue;
        compared++;
        expect({ id: node.testID, shown: app.count(`id:${node.testID}`) }).toEqual({ id: node.testID, shown: 1 });
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID,
          height: node.bounds.height,
          fill: node.background,
        });
      }
      expect(compared).toBeGreaterThan(100);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});

describe("WorkStatusCollapsibleSection", () => {
  test("saved expansion overrides a section default and keeps below-title actions independent", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toContain("Guest action");
    expect(app.count("id:wsp-collapsible-stored-body")).toBe(0);
    expect(app.accessibility("id:wsp-collapsible-stored-toggle")?.expanded).toBe(false);
    await app.press("id:wsp-collapsible-stored-toggle");
    expect(app.shows("id:wsp-collapsible-stored-body")).toBe(true);
    expect(app.accessibility("id:wsp-collapsible-stored-toggle")?.expanded).toBe(true);
    await app.press("id:wsp-collapsible-stored-action-button");
    expect(probeCount(app, "wsp-collapsible-stored:action")).toBe(1);
    expect(app.shows("id:wsp-collapsible-stored-body")).toBe(true);
  });

  test("titleAction sits between the title and summary without toggling the section on press", async () => {
    const app = await openUnit(unit);
    const title = app.layout("id:wsp-collapsible-title-action-title")!;
    const action = app.layout("id:wsp-collapsible-title-action-title-action")!;
    const summary = app.layout("id:wsp-collapsible-title-action-summary")!;
    expect(title.x).toBeLessThan(action.x);
    expect(action.x).toBeLessThan(summary.x);
    expect(app.accessibility("id:wsp-collapsible-title-action-toggle")).toMatchObject({ role: "button", name: "Usage", expanded: false });
    await app.press("id:wsp-collapsible-title-action-title-action-button");
    expect(probeCount(app, "wsp-collapsible-title-action:title-action")).toBe(1);
    expect(app.accessibility("id:wsp-collapsible-title-action-toggle")?.expanded).toBe(false);
    expect(app.count("id:wsp-collapsible-title-action-body")).toBe(0);
  });

  test("a default shows its body until toggled; collapsed content stands in while folded", async () => {
    const app = await openUnit(unit);
    expect(app.shows("id:wsp-collapsible-expanded-body")).toBe(true);
    expect(app.count("id:wsp-collapsible-collapsed-body")).toBe(0);
    expect(app.shows("id:wsp-collapsible-collapsed-content-collapsed")).toBe(true);
    await app.press("id:wsp-collapsible-collapsed-content-toggle");
    expect(app.shows("id:wsp-collapsible-collapsed-content-body")).toBe(true);
    expect(app.count("id:wsp-collapsible-collapsed-content-collapsed")).toBe(0);
    await app.press("id:wsp-collapsible-expanded-toggle");
    expect(app.count("id:wsp-collapsible-expanded-body")).toBe(0);
  });

  test("touch sections wrap their body in a card and show the chevron at the end", async () => {
    const app = await openUnit(unit);
    expect(app.shows("id:wsp-collapsible-touch-card")).toBe(true);
    expect(app.shows("id:wsp-collapsible-touch-collapsed-card")).toBe(true);
    const chevron = app.layout("id:wsp-collapsible-touch-chevron")!;
    const title = app.layout("id:wsp-collapsible-touch-title")!;
    expect(chevron.x).toBeGreaterThan(title.x);
  });

  test("a desktop section with an icon shows the icon while folded and the chevron on hover", async () => {
    const app = await openUnit(unit);
    expect(app.viewStyle("id:wsp-collapsible-collapsed-chevron")?.effectiveOpacity).toBe(0);
    await app.hover("id:wsp-collapsible-collapsed-toggle");
    expect(app.viewStyle("id:wsp-collapsible-collapsed-chevron")?.effectiveOpacity).toBe(1);
    expect(app.viewStyle("id:wsp-collapsible-expanded-chevron")?.effectiveOpacity).toBe(1);
  });

  test("Tab reaches the toggle and Space folds it", async () => {
    const app = await openUnit(unit);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.shows("id:wsp-collapsible-collapsed-body")).toBe(true);
  });
});

describe("WorkStatusSection", () => {
  test("a section heading is a heading, its summary sits at the end and its subject stands in when there is no summary", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:wsp-section-title")).toMatchObject({ role: "header", name: "Context" });
    expect(app.layout("id:wsp-section-summary")!.x).toBeGreaterThan(app.layout("id:wsp-section-title")!.x);
    expect(app.texts()).toContain("main");
    expect(app.count("id:wsp-section-bare-summary")).toBe(0);
    expect(app.count("id:wsp-section-touch-icon")).toBe(0);
    expect(app.shows("id:wsp-section-touch-card")).toBe(true);
    expect(app.layout("id:wsp-section-rtl-summary")!.x).toBeLessThan(app.layout("id:wsp-section-rtl-title")!.x);
  });
});

describe("WorkStatusRow", () => {
  test("a pressable row is a button named by its label or aria label, and reports its press once", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:wsp-row-button")).toMatchObject({ role: "button", name: "Open folder", expanded: false });
    expect(app.accessibility("id:wsp-row-button-named")).toMatchObject({ role: "button", name: "Show session cost details" });
    await app.press("id:wsp-row-button");
    expect(probeCount(app, "wsp-row-button:click")).toBe(1);
    expect(app.accessibility("id:wsp-row")?.role ?? null).not.toBe("button");
  });

  test("a row with a tooltip shows it on hover", async () => {
    const app = await openUnit(unit);
    await app.hover("id:wsp-row-tooltip");
    await app.waitFor("id:wsp-row-tooltip-tooltip");
    expect(app.texts()).toContain("Input and output tokens of this session");
  });

  test("Escape hides the hint under the pointer once, every time it shows, then goes to the app again", async () => {
    const app = await openUnit(unit, { platform: "linux" }, { escape: "true" });
    const hint = "id:wsp-row-tooltip-tooltip";
    for (const round of [0, 1]) {
      await app.hover("id:wsp-row-tooltip");
      await app.waitFor(hint);
      await app.keyboard.press("escape");
      await app.waitFor(hint, { state: "gone" });
      expect(probeCount(app, "app:escape")).toBe(round * 2);
      await app.keyboard.press("escape");
      expect(probeCount(app, "app:escape")).toBe(round * 2 + 1);
      await app.hover("id:wsp-row-button");
      await app.keyboard.press("escape");
      expect(probeCount(app, "app:escape")).toBe(round * 2 + 2);
    }
  });

  test("two lines put the detail under the label; touch rows are 44 points tall", async () => {
    const app = await openUnit(unit);
    expect(app.layout("id:wsp-row-detail-detail")!.y).toBeGreaterThan(app.layout("id:wsp-row-detail-label")!.y);
    expect(app.layout("id:wsp-row-touch")!.height).toBe(44);
    expect(app.layout("id:wsp-row")!.height).toBe(26);
    expect(app.layout("id:wsp-row-rtl-value")!.x).toBeLessThan(app.layout("id:wsp-row-rtl-label")!.x);
  });
});

describe("actions, pills, callouts, notes", () => {
  test("a row action reports its press once, a disabled one takes none", async () => {
    const app = await openUnit(unit);
    await app.press("id:wsp-action-warning");
    expect(probeCount(app, "wsp-action-warning:click")).toBe(1);
    await expect(app.press("id:wsp-action-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "wsp-action-disabled:click")).toBe(0);
    const opacity = app.viewStyle("id:wsp-action-disabled")?.effectiveOpacity ?? Number.NaN;
    expect(Math.abs(opacity - 0.5)).toBeLessThan(0.001);
    expect(app.accessibility("id:wsp-action-info")).toMatchObject({ role: "button", name: "Open the pull request" });
  });

  test("a named row action shows its name as a tooltip", async () => {
    const app = await openUnit(unit);
    await app.hover("id:wsp-action-info");
    await app.waitUntil(() => app.texts().includes("Open the pull request"));
  });

  test("a note with a tooltip shows it on hover", async () => {
    const app = await openUnit(unit);
    await app.hover("id:wsp-note-tooltip");
    await app.waitUntil(() => app.texts().includes("Full note in the tooltip"));
  });

  test("a long callout stays on one line", async () => {
    const app = await openUnit(unit);
    const height = app.layout("id:wsp-callout")!.height;
    expect(Math.abs(app.layout("id:wsp-callout-long")!.height - height)).toBeLessThanOrEqual(1);
    expect(app.layout("id:wsp-note-truncate")!.height).toBeLessThan(app.layout("id:wsp-note-wrap")!.height);
  });

  test("a finger held on a row action shows its hint, and lifting it does not press the action", async () => {
    const app = await openUnit("work-status-primitives", { platform: "ios", clock: {} });
    await app.dragAndHold("id:wsp-action-info", { x: 0 }, { hold: 650 });
    expect(app.texts()).toContain("Open the pull request");
    await app.drop();
    expect(probeCount(app, "wsp-action-info:click")).toBe(0);
    await app.press("id:wsp-action-info");
    expect(probeCount(app, "wsp-action-info:click")).toBe(1);
  });
});

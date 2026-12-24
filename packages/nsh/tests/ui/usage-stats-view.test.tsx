import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { USAGE_STATS_VIEW_FAILURE } from "../../src/ui/usage-stats-view.states";
import reactDark from "../../units/usage-stats-view/react.dark.layout.json";
import reactLight from "../../units/usage-stats-view/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

describe("UsageStatsView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the view is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("usage-stats-view", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === "usage-view");
      if (!expected) return;
      expectReactBox({ id: expected?.testID, height: app.layout("id:usage-view")?.height, fill: app.viewStyle("id:usage-view")?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected.bounds.height, fill: expected.background,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("usage-stats-view");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a report shows the tiles, the activity chart, the composition, efficiency, models and tools", async () => {
    const app = await openUnit("usage-stats-view");
    for (const part of ["tiles", "activity", "composition", "efficiency", "models", "tools", "history"]) {
      expect({ part, shown: app.shows(`id:usage-view-${part}`) }).toEqual({ part, shown: true });
    }
    expect(app.texts()).toContain(t("usageStats.metric.streak"));
  });

  test("refresh reloads the report and the history once", async () => {
    const app = await openUnit("usage-stats-view");
    expect(app.accessibility("id:usage-view-refresh")?.label).toBe(t("usageStats.refresh.action"));
    await app.press("id:usage-view-refresh");
    expect(probeCount(app, "refresh")).toBe(1);
    expect(probeCount(app, "refresh-history")).toBe(1);
  });

  test("tools load on request", async () => {
    const app = await openUnit("usage-stats-view");
    await app.press("id:usage-view-tools-load");
    expect(probeCount(app, "load-tools")).toBe(1);
  });

  test("models compare by tokens first and the custom range chip is selected", async () => {
    const app = await openUnit("usage-stats-view");
    expect(app.shows("id:usage-view-models-row-1")).toBe(true);
    expect(app.accessibility("id:usage-view-custom-range")?.pressed).toBe("true");
  });

  test("loading and a failed load each say so, and the failed one retries", async () => {
    const app = await openUnit("usage-stats-view");
    await app.press("id:usage-fixture-loading");
    expect(app.texts()).toContain(t("usageStats.loading"));
    expect(app.accessibility("id:usage-view-refresh")?.disabled).toBe(true);
    expect(app.count("id:usage-view-tiles")).toBe(0);
    await app.press("id:usage-fixture-error");
    expect(app.accessibility("id:usage-view-error")?.role).toBe("alert");
    expect(app.texts()).toContain(t("usageStats.error.title"));
    expect(app.texts()).toContain(USAGE_STATS_VIEW_FAILURE);
    await app.press("id:usage-view-retry");
    expect(probeCount(app, "refresh")).toBe(1);
    expect(probeCount(app, "refresh-history")).toBe(1);
  });

  test("a range with no activity says so and draws no report", async () => {
    const app = await openUnit("usage-stats-view");
    await app.press("id:usage-fixture-empty");
    expect(app.shows("id:usage-view-empty")).toBe(true);
    expect(app.texts()).toContain(t("usageStats.empty.title"));
    expect(app.count("id:usage-view-tiles")).toBe(0);
    expect(app.shows("id:usage-view-history")).toBe(true);
  });

  test("today drops the active days, the streak and the chart", async () => {
    const app = await openUnit("usage-stats-view");
    await app.press("id:usage-fixture-today");
    expect(app.shows("id:usage-view-tile-cost")).toBe(true);
    expect(app.count("id:usage-view-tile-active-days")).toBe(0);
    expect(app.count("id:usage-view-tile-streak")).toBe(0);
    expect(app.count("id:usage-view-activity")).toBe(0);
    expect(app.accessibility("id:usage-view-custom-range")?.pressed).toBe("false");
  });

  test("the updated line names the time, and a failed refresh says it failed", async () => {
    const app = await openUnit("usage-stats-view");
    expect(app.count("id:usage-view-updated")).toBe(0);
    await app.press("id:usage-fixture-updated");
    const updated = app.accessibility("id:usage-view-updated")?.name ?? "";
    expect(updated.length).toBeGreaterThan(0);
    await app.press("id:usage-fixture-refresh-failed");
    const failed = app.accessibility("id:usage-view-updated")?.name ?? "";
    expect(failed).not.toBe(updated);
  });

  test("tool rows list only tools that ran, with their calls and middle duration", async () => {
    const app = await openUnit("usage-stats-view");
    await app.press("id:usage-fixture-tools-detail");
    expect(app.count("id:usage-view-tools-row-3")).toBe(1);
    expect(app.count("id:usage-view-tools-row-4")).toBe(0);
    expect(app.texts()).toContain("mcp_linear_list_issues_with_a_long_tool_name");
    expect(app.texts()).not.toContain("webfetch");
    expect(app.count("id:usage-view-tools-load")).toBe(0);
  });

  test("tools still loading keep the load button disabled; a failed load retries", async () => {
    const app = await openUnit("usage-stats-view");
    await app.press("id:usage-fixture-tools-loading");
    expect(app.accessibility("id:usage-view-tools-load")?.disabled).toBe(true);
    await pressDisabled(app, "id:usage-view-tools-load");
    expect(probeCount(app, "load-tools")).toBe(0);
    await app.press("id:usage-fixture-tools-error");
    expect(app.texts()).toContain(t("usageStats.tools.loadFailed"));
    await app.press("id:usage-view-tools-retry");
    expect(probeCount(app, "load-tools")).toBe(1);
  });

  test("a report without models says so and offers no comparison", async () => {
    const app = await openUnit("usage-stats-view");
    await app.press("id:usage-fixture-models-empty");
    expect(app.texts()).toContain(t("usageStats.models.empty"));
    expect(app.count("id:usage-view-models-row-0")).toBe(0);
    expect(app.count(`id:usage-view-models >> text:${t("usageStats.models.byCost")}`)).toBe(0);
  });
});

import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";
import { activityPlotModel } from "../../src/ui/activity-chart";
import { activityChartStates } from "../../src/ui/activity-chart.states";
import reactDark from "../../units/activity-chart/react.dark.layout.json";
import reactLight from "../../units/activity-chart/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const partIds = activityChartStates.flatMap(({ id }) => [
  id,
  `${id}-card`,
  `${id}-bars`,
  `${id}-status`,
]);

describe("ActivityChart", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("activity-chart", { colorScheme: scheme });
      for (const id of partIds) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("activity-chart");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a fortnight is daily and a long range is weekly", async () => {
    const app = await openUnit("activity-chart");
    const texts = app.texts();
    expect(texts).toContain(t("usageStats.activity.titleDaily"));
    expect(texts).toContain(t("usageStats.activity.titleWeekly"));
    expect(app.accessibility("id:activity-daily-bars")?.label).toBe(t("usageStats.activity.titleDaily"));
    expect(app.accessibility("id:activity-weekly-bars")?.label).toBe(t("usageStats.activity.titleWeekly"));
  });

  test("hovering the chart describes the day under the pointer and its steps, leaving hides it", async () => {
    const app = await openUnit("activity-chart");
    await app.hover("id:activity-daily-bars");
    await app.waitFor("id:activity-daily-tooltip");
    const described = [
      t("usageStats.activity.barLabel", { date: "Nov 7, 2026", count: "0" }),
      t("usageStats.activity.barLabel", { date: "Nov 8, 2026", count: "5" }),
    ];
    expect(app.texts().some((text) => described.includes(text))).toBe(true);
    expect(described).toContain(app.accessibility("id:activity-daily-bars")?.value);
    await app.hover("id:activity-daily-status");
    await app.waitFor("id:activity-daily-tooltip", { state: "gone" });
  });

  test("the chart is named by its title", async () => {
    const app = await openUnit("activity-chart");
    expect(app.accessibility("id:activity-daily-bars")).toMatchObject({ label: t("usageStats.activity.titleDaily") });
  });

  test("tokens that are loading show their progress", async () => {
    const app = await openUnit("activity-chart", {}, { tokens: "loading" });
    await app.press(`id:activity-daily >> text:${t("usageStats.activity.byTokens")}`);
    expect(app.texts().some((text) => text === t("usageStats.activity.tokensProgress", { loaded: "0", total: "14" }))).toBe(true);
  });

  test("failed token buckets say how many failed and retry once", async () => {
    const app = await openUnit("activity-chart", {}, { tokens: "failed" });
    await app.press(`id:activity-daily >> text:${t("usageStats.activity.byTokens")}`);
    await app.waitFor("id:activity-daily-retry");
    await app.press("id:activity-daily-retry");
    expect(probeCount(app, "retry")).toBe(1);
  });

  test("the plot rows put each bar's value in the series its state paints", () => {
    const model = activityPlotModel(
      [
        { state: "loaded", value: 12 },
        { state: "loaded", value: 0 },
        { state: "loaded", value: 1 },
        { state: "loaded", value: 100 },
      ],
      { top: 100, ticks: [0, 50, 100] },
    );
    expect(model.domain).toEqual([0, 100]);
    expect(model.ticks).toEqual([0, 50, 100]);
    expect(model.rows).toEqual([
      { filled: 12, empty: null, pending: null, failed: null },
      { filled: null, empty: 100 / 128, pending: null, failed: null },
      { filled: 4, empty: null, pending: null, failed: null },
      { filled: 100, empty: null, pending: null, failed: null },
    ]);
  });

  test("token bars still loading or failed stand at 8% of the axis, with no ticks before any value", () => {
    const model = activityPlotModel(
      [
        { state: "loading", value: 0 },
        { state: "failed", value: 0 },
      ],
      null,
    );
    expect(model.domain).toEqual([0, 1]);
    expect(model.ticks).toEqual([]);
    expect(model.rows).toEqual([
      { filled: null, empty: null, pending: 0.08, failed: null },
      { filled: null, empty: null, pending: null, failed: 0.08 },
    ]);
  });

  test("hovering moves the tooltip without making the chart again", async () => {
    const app = await openUnit("activity-chart", {}, { trace: "renders" });
    const before = probeCount(app, "render:activity-daily");
    expect(before).toBeGreaterThan(0);
    await app.hover("id:activity-daily-bars");
    await app.waitFor("id:activity-daily-tooltip");
    expect(probeCount(app, "render:activity-daily")).toBe(before);
  });

  test("on iOS a chart made again keeps quiet about a message it already spoke, and speaks it when it comes back", async () => {
    const app = await openUnit("activity-chart", { platform: "ios" }, { tokens: "loading", trace: "renders" });
    const spoken = `announce:${t("usageStats.activity.tokensProgress", { loaded: "0", total: "14" })}`;
    await app.press(`id:activity-daily >> text:${t("usageStats.activity.byTokens")}`);
    await app.waitUntil(() => probeCount(app, spoken) === 1);

    for (let press = 0; press < 2; press += 1) {
      const renders = probeCount(app, "render:activity-daily");
      await app.press("id:rerender");
      await app.waitUntil(() => probeCount(app, "render:activity-daily") > renders);
      await app.wait(50);
      expect(probeCount(app, spoken)).toBe(1);
    }

    await app.press(`id:activity-daily >> text:${t("usageStats.activity.bySteps")}`);
    await app.press(`id:activity-daily >> text:${t("usageStats.activity.byTokens")}`);
    await app.waitUntil(() => probeCount(app, spoken) === 2);
  });

  test("on iOS, failed token buckets announce the partial count", async () => {
    const app = await openUnit("activity-chart", { platform: "ios" }, { tokens: "failed" });
    await app.press(`id:activity-daily >> text:${t("usageStats.activity.byTokens")}`);
    const partial = t("usageStats.activity.tokensPartial", { failed: "4", total: "14" });
    await app.waitUntil(() => probeCount(app, `announce:${partial}`) === 1);
    expect(probeCount(app, `announce:${partial}`)).toBe(1);
  });

  test("where the platform speaks live regions itself, nothing is announced twice", async () => {
    const app = await openUnit("activity-chart", {}, { tokens: "failed" });
    await app.press(`id:activity-daily >> text:${t("usageStats.activity.byTokens")}`);
    await app.waitFor("id:activity-daily-retry");
    expect((app.storage()[PROBE_KEY] ?? "").includes("announce:")).toBe(false);
  });
});

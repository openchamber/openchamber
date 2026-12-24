import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import { expectChoiceKeepsFocus } from "../helpers/chip-focus";
import { t } from "../../src/lib/i18n";
import { usageHistorySectionStates } from "../../src/ui/usage-history-section.states";
import reactDark from "../../units/usage-history-section/react.dark.layout.json";
import reactLight from "../../units/usage-history-section/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const fixedParts = ["", "-card", "-totals", "-chart", "-chart-bars", "-groups", "-empty", "-status"];
const partIds = usageHistorySectionStates.flatMap(({ id }) => [
  ...fixedParts.map((part) => `${id}${part}`),
  ...Array.from({ length: 6 }, (_, index) => `${id}-groups-${index}`),
  ...Array.from({ length: 14 }, (_, index) => `${id}-chart-bar-${index}`),
]);

describe("UsageHistorySection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("usage-history-section", { colorScheme: scheme });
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
    const app = await openUnit("usage-history-section");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a range with spending shows the daily cost caption, the totals and a row per provider", async () => {
    const app = await openUnit("usage-history-section");
    const texts = app.texts();
    expect(texts).toContain(t("usageStats.history.title"));
    expect(texts).toContain(t("usageStats.history.captionDailyCost"));
    expect(texts).toContain(t("usageStats.history.totalBilled"));
    expect(app.shows("id:history-all-groups-0")).toBe(true);
    expect(app.shows("id:history-all-chart-bar-13")).toBe(true);
    expect(app.shows("id:history-all-chart-bar-14")).toBe(false);
  });

  test("a range without days says the history is empty", async () => {
    const app = await openUnit("usage-history-section");
    expect(app.shows("id:history-empty-empty")).toBe(true);
    expect(app.shows("id:history-empty-card")).toBe(false);
    expect(app.texts()).toContain(t("usageStats.history.empty"));
  });

  test("an unpriced model's row carries the hint", async () => {
    const app = await openUnit("usage-history-section");
    const hints = Array.from({ length: 6 }, (_, index) => app.count(`id:history-all-groups-${index}-hint`)).reduce((sum, count) => sum + count, 0);
    expect(hints > 0).toBe(true);
  });

  test("hovering a bar shows its tooltip and leaving hides it", async () => {
    const app = await openUnit("usage-history-section");
    expect(app.shows("id:history-all-chart-tooltip")).toBe(false);
    await app.hover("id:history-all-chart-bar-3");
    await app.waitFor("id:history-all-chart-tooltip");
    await app.hover("id:history-all-groups-0");
    await app.waitFor("id:history-all-chart-tooltip", { state: "gone" });
  });

  test("Tab shows the last day, the arrows move through the days and leaving hides the tooltip", async () => {
    const app = await openUnit("usage-history-section");
    const day = (date: string) => app.texts().some((text) => text.startsWith(`${date}: `));
    await app.press("id:history-all-dimension-chip-provider");
    for (let step = 0; step < 6 && app.count("id:history-all-chart-tooltip") === 0; step += 1) await app.keyboard.press("tab");
    expect(day("Nov 14, 2026")).toBe(true);
    await app.keyboard.press("left");
    expect(day("Nov 13, 2026")).toBe(true);
    await app.keyboard.press("home");
    expect(day("Nov 1, 2026")).toBe(true);
    await app.keyboard.press("right");
    expect(day("Nov 2, 2026")).toBe(true);
    await app.keyboard.press("end");
    expect(day("Nov 14, 2026")).toBe(true);
    await app.keyboard.press("tab");
    await app.waitFor("id:history-all-chart-tooltip", { state: "gone" });
  });

  test("the chart is a group named by the section title", async () => {
    const app = await openUnit("usage-history-section");
    expect(app.accessibility("id:history-all-chart-bars")).toMatchObject({ role: "group", label: t("usageStats.history.title") });
  });

  test("Space and Enter on a grouping keep the focus on it and regroup the rows", async () => {
    const app = await openUnit("usage-history-section");
    const chip = (dimension: string) => `id:history-all-dimension-chip-${dimension}`;
    const before = app.texts();
    await expectChoiceKeepsFocus(app, { from: chip("provider"), to: chip("model"), tabsToTarget: 2 });
    expect(app.texts()).not.toEqual(before);
  });
});

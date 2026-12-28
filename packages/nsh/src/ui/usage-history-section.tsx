import { computed, keymap, platform, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";
import type { HistoryBar, HistoryDimension, HistoryGroup, HistoryMetric, HistoryTotals } from "@/components/views/usage/usageHistoryModel";
import {
  OTHER_GROUP,
  UNATTRIBUTED_GROUP,
  buildHistorySeries,
  chartGroupKeys,
  createPriceLookup,
  groupHistory,
  historyDayRange,
  historyTotals,
  selectHistoryDays,
} from "@/components/views/usage/usageHistoryModel";
import type { UsageHistory } from "@/components/views/usage/usageHistoryStore";
import { parseDay } from "@/components/views/usage/usageStatsFormat";
import { activityAxisScale, isSameLocalDay, projectDisplayName } from "@/components/views/usage/usageStatsModel";
import type { UsageRange } from "@/components/views/usage/usageStatsModel";
import { getProviderModelDisplayName } from "@/lib/modelDisplay";
import { useConfigStore } from "@/stores/useConfigStore";

import { currentIntlLocale, t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { touchType } from "../host/touch-type";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { LiveAnnouncement } from "./live-announcement";
import { ProviderLogo } from "./provider-logo";
import { rowTooltip } from "./row-tooltip";
import { SettingsChipGroup } from "./settings-section";
import { Spinner } from "./spinner";
import { TooltipContent, TooltipView } from "./tooltip";
import { Section } from "./usage-stats-section";
import { scaled } from "./root-size";

const GLOBAL_PROJECT_KEY = "global";
const CHATS_PROJECT_KEY = "chats";
const CHART_HEIGHT = 128;
const historyType = (desktop: string) => touchType() ? "text-[16px] leading-[23px]" : desktop;
const axisLineHeight = () => touchType() ? 23 : 17;

const DIMENSIONS: readonly HistoryDimension[] = ["provider", "model", "project"];

const DIMENSION_LABEL_KEYS = {
  provider: "usageStats.history.byProvider",
  model: "usageStats.history.byModel",
  project: "usageStats.history.byProject",
} as const satisfies Record<HistoryDimension, I18nKey>;

const CAPTION_KEYS = {
  day: { spend: "usageStats.history.captionDailyCost", tokens: "usageStats.history.captionDailyTokens" },
  week: { spend: "usageStats.history.captionWeeklyCost", tokens: "usageStats.history.captionWeeklyTokens" },
} as const satisfies Record<"day" | "week", Record<HistoryMetric, I18nKey>>;

const SEGMENT_CLASSES = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5"] as const;
const OTHER_SEGMENT_CLASS = "bg-muted-foreground";

type NumberFormatter = { format: (value: number) => string };

export type HistoryFormats = {
  integer: NumberFormatter;
  compact: NumberFormatter;
  cost: NumberFormatter;
  costCompact: NumberFormatter;
  day: { format: (date: Date) => string };
};

export type HistoryProjectLabel = { id: string; label: string };

export type UsageHistoryEntry = {
  history: UsageHistory | null;
  syncing: boolean;
  error: string | null;
};

export type UsageHistorySectionProps = {
  range: UsageRange;
  project: { id: string; path: string } | null;
  projectLabels: readonly HistoryProjectLabel[];
  formats: HistoryFormats;
  entry?: UsageHistoryEntry;
  opencodeProjectID?: string | null;
  modelCost?: Parameters<typeof createPriceLookup>[0];
  formatSavedTime?: (timestamp: number) => string;
  testID?: string;
};

const EMPTY_ENTRY: UsageHistoryEntry = { history: null, syncing: false, error: null };

const defaultSavedTime = (timestamp: number): string =>
  isSameLocalDay(timestamp, Date.now())
    ? new DateTimeFormat(currentIntlLocale(), { hour: "numeric", minute: "2-digit" }).format(new Date(timestamp))
    : new DateTimeFormat(currentIntlLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(timestamp));

const segmentClass = (chartKeys: readonly string[], key: string) => {
  const index = chartKeys.indexOf(key);
  return index >= 0 ? SEGMENT_CLASSES[index] : OTHER_SEGMENT_CLASS;
};

function projectLabel(key: string, history: UsageHistory | null, labels: readonly HistoryProjectLabel[], noProject: string): string {
  if (key === GLOBAL_PROJECT_KEY) return noProject;
  const sidebar = labels.find((entry) => entry.id === key);
  if (sidebar) return sidebar.label;
  const known = history?.projects.find((entry) => entry.key === key);
  return known ? projectDisplayName({ label: known.name, path: known.path }) : key;
}

function HistoryTotalsRow(props: { totals: HistoryTotals; formats: HistoryFormats; testID?: string }) {
  return () => {
    const { totals, formats } = props;
    const items: { label: string; value: string }[] = [{ label: t("usageStats.history.totalBilled"), value: formats.cost.format(totals.cost) }];
    if (totals.estimate > 0) {
      items.push({
        label: t("usageStats.history.totalEstimated"),
        value: t("usageStats.history.estimate", { estimate: formats.cost.format(totals.estimate) }),
      });
    }
    items.push(
      { label: t("usageStats.metric.tokens"), value: formats.compact.format(totals.tokens) },
      { label: t("usageStats.metric.prompts"), value: formats.integer.format(totals.prompts) },
    );
    return (
      <View testID={props.testID} class="flex-row flex-wrap gap-x-5 gap-y-1">
        {items.map((item, index) => (
          <View testID={props.testID ? `${props.testID}-${index}` : undefined} class="min-w-0 flex-row items-baseline gap-1.5">
            <Text class={`text-muted-foreground ${historyType("text-[12px] leading-[17px]")}`}>{item.label}</Text>
            <Text class={`font-semibold tabular-nums text-foreground ${historyType("text-[13.5px] leading-[20px]")}`}>{item.value}</Text>
          </View>
        ))}
      </View>
    );
  };
}

const FOCUS_ON_FINISHED_TAP = platform.idiom === "phone" || platform.idiom === "pad";

function HistoryChart(props: {
  bars: HistoryBar[];
  metric: HistoryMetric;
  chartKeys: readonly string[];
  formats: HistoryFormats;
  labelOf: (key: string) => string;
  title: string;
  testID?: string;
}) {
  const active = signal<number | null>(null);
  let release: (() => void) | undefined;
  let group: ViewRef | undefined;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const move = (key: "left" | "right" | "home" | "end") => {
    const count = props.bars.length;
    if (count === 0) return;
    const current = active() ?? count - 1;
    active.set(key === "left" ? Math.max(0, current - 1) : key === "right" ? Math.min(count - 1, current + 1) : key === "home" ? 0 : count - 1);
  };
  return () => {
    const { bars, metric, chartKeys, formats } = props;
    const max = Math.max(0, ...bars.map((bar) => bar.total));
    const scale = activityAxisScale(max, false);
    const count = bars.length;
    const activeIndex = () => {
      const current = active();
      return current !== null && current < count ? current : null;
    };
    const dimmed = (index: number) => {
      const current = activeIndex();
      return current !== null && index !== current;
    };
    const format = (value: number) => (metric === "spend" ? formats.cost.format(value) : formats.compact.format(value));
    const tick = (value: number) => (metric === "spend" ? formats.costCompact.format(value) : formats.compact.format(value));
    const axisFraction = (value: number) => (scale.top > 0 ? value / scale.top : 0);
    const dateOf = (bar: HistoryBar) =>
      bar.start === bar.end
        ? formats.day.format(parseDay(bar.start))
        : `${formats.day.format(parseDay(bar.start))} – ${formats.day.format(parseDay(bar.end))}`;
    const labelTop = (value: number) => {
      const top = (1 - axisFraction(value)) * scaled(CHART_HEIGHT);
      if (value === scale.top) return top;
      if (value === 0) return top - axisLineHeight();
      return top - axisLineHeight() / 2;
    };
    return (
      <View testID={props.testID} style={{ direction: "ltr" }}>
        <View class="h-32 flex-row gap-2">
          <View class="relative w-12 shrink-0" accessibilityElementsHidden>
            {scale.ticks.map((value) => (
              <Text
                testID={id(`tick-${value}`)}
                class={`absolute end-0 tabular-nums text-muted-foreground ${historyType("text-[12px] leading-[17px]")}`}
                style={{ top: labelTop(value) }}
              >
                {tick(value)}
              </Text>
            ))}
          </View>
          <View class="relative min-w-0 flex-1">
            <View class="pointer-events-none absolute inset-0" accessibilityElementsHidden>
              {scale.ticks.map((value) => (
                <View
                  class={cx("absolute inset-x-0 border-t border-edge", value === 0 ? "opacity-70" : "opacity-40")}
                  style={{ bottom: axisFraction(value) * scaled(CHART_HEIGHT) }}
                />
              ))}
            </View>
            <View
              testID={id("bars")}
              ref={(node: ViewRef) => { group = node; }}
              role="group"
              focusable
              accessibilityLabel={props.title}
              onFocus={() => {
                if (active() === null) active.set(count > 0 ? count - 1 : null);
                release?.();
                const options = { forFocus: true, when: "always" } as const;
                const bound = (["left", "right", "home", "end"] as const).map((key) => keymap.bind(key, () => move(key), options));
                release = () => bound.forEach((remove) => remove());
              }}
              onBlur={() => {
                release?.();
                release = undefined;
                active.set(null);
              }}
              onMouseLeave={() => active.set(null)}
              onPressDown={FOCUS_ON_FINISHED_TAP ? undefined : () => group?.focus()}
              onPress={FOCUS_ON_FINISHED_TAP ? () => group?.focus() : undefined}
              class="relative h-full flex-row items-end gap-px rounded-sm focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"
            >
              {bars.map((bar, index) => {
                const height = bar.total > 0 && scale.top > 0 ? Math.max(4, (bar.total / scale.top) * 100) : 0;
                return (
                  <View testID={id(`bar-${index}`)} class="h-full min-w-0 flex-1 flex-row items-end" onMouseEnter={() => active.set(index)}>
                    {height > 0 ? (
                      <View
                        testID={id(`bar-${index}-fill`)}
                        class={cx("w-full flex-col-reverse overflow-hidden rounded-t-[2px] transition-opacity duration-100", dimmed(index) && "opacity-40")}
                        style={{ height: `${height}%` }}
                      >
                        {bar.segments
                          .filter((segment) => segment.value > 0)
                          .map((segment) => (
                            <View
                              class={cx("w-full shrink-0", segmentClass(chartKeys, segment.key))}
                              style={{ height: `${(segment.value / bar.total) * 100}%` }}
                            />
                          ))}
                      </View>
                    ) : (
                      <View class="h-px w-full bg-edge" />
                    )}
                  </View>
                );
              })}
              {() => {
                const current = activeIndex();
                if (current === null) return null;
                const activeBar = bars[current];
                return (
                  <View
                    testID={id("tooltip")}
                    accessibilityLiveRegion="polite"
                    class={cx(
                      "pointer-events-none absolute top-full z-10 mt-1.5 w-max max-w-64 flex-col gap-0.5 rounded-xl border border-edge bg-oc-glass-tooltip px-3 py-1.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-surface-elevated-foreground",
                      current < count / 3 ? "-translate-x-[15%]" : current > (count * 2) / 3 ? "-translate-x-[85%]" : "-translate-x-1/2",
                    )}
                    style={{ left: `${((current + 0.5) / count) * 100}%` }}
                  >
                    <Text>{t("usageStats.history.barLabel", { date: dateOf(activeBar), value: format(activeBar.total) })}</Text>
                    {activeBar.segments
                      .filter((segment) => segment.value > 0)
                      .map((segment) => (
                        <View class={`min-w-0 flex-row items-center gap-1.5 text-muted-foreground ${historyType("text-[12px] leading-[17px]")}`}>
                          <View class={cx("size-2 shrink-0 rounded-full", segmentClass(chartKeys, segment.key))} accessibilityElementsHidden />
                          <Text class="min-w-0 truncate">{props.labelOf(segment.key)}</Text>
                          <Text class="ms-auto shrink-0 ps-2 tabular-nums text-foreground">{format(segment.value)}</Text>
                        </View>
                      ))}
                  </View>
                );
              }}
            </View>
          </View>
        </View>
        {count > 0 ? (
          <View class="mt-1.5 flex-row gap-2">
            <View class="w-12 shrink-0" accessibilityElementsHidden />
            <View class={`flex-1 flex-row justify-between gap-2 text-muted-foreground ${historyType("text-[12px] leading-[17px]")}`}>
              <Text testID={id("first-day")}>{formats.day.format(parseDay(bars[0].start))}</Text>
              <Text testID={id("last-day")}>{formats.day.format(parseDay(bars[count - 1].end))}</Text>
            </View>
          </View>
        ) : null}
      </View>
    );
  };
}

function HistoryGroupList(props: {
  groups: HistoryGroup[];
  chartKeys: readonly string[];
  formats: HistoryFormats;
  labelOf: (group: HistoryGroup) => string;
  providerOf: (group: HistoryGroup) => string | null;
  money: (value: { cost: number; estimate: number }) => string;
  testID?: string;
}) {
  return () => (
    <View testID={props.testID} class="flex-col gap-2">
      {props.groups.map((group, index) => {
        const chartIndex = props.chartKeys.indexOf(group.key);
        const label = props.labelOf(group);
        const provider = props.providerOf(group);
        const hint = [
          group.estimate > 0 ? t("usageStats.history.estimateHint") : null,
          group.unpriced > 0 ? t("usageStats.history.unpricedHint", { tokens: props.formats.compact.format(group.unpriced) }) : null,
        ]
          .filter(Boolean)
          .join(" ");
        const rowID = props.testID ? `${props.testID}-${index}` : undefined;
        const value = (
          <Text testID={rowID ? `${rowID}-value` : undefined} class={`tabular-nums text-muted-foreground ${historyType("text-[12px] leading-[17px]")}`}>
            {t("usageStats.history.rowValue", { tokens: props.formats.compact.format(group.tokens), cost: props.money(group) })}
          </Text>
        );
        return (
          <View testID={rowID} class="min-w-0 flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
            <View class={cx("size-2 shrink-0 rounded-full", chartIndex >= 0 ? SEGMENT_CLASSES[chartIndex] : OTHER_SEGMENT_CLASS)} accessibilityElementsHidden />
            {group.providerID ? (
              <ProviderLogo providerId={group.providerID} alt="" class="size-4 shrink-0" />
            ) : (
              <Icon name={group.projectKey !== null ? "folder" : "contract-up-down"} class="size-4 shrink-0 text-muted-foreground" />
            )}
            <View class="min-w-32 flex-1 flex-row items-baseline gap-1.5 overflow-hidden">
              <Text testID={rowID ? `${rowID}-label` : undefined} class={`min-w-0 flex-1 truncate whitespace-nowrap text-foreground ${historyType("text-[13.5px] leading-[20px]")}`}>
                {label}
              </Text>
              {provider ? (
                <Text testID={rowID ? `${rowID}-provider` : undefined} class={`hidden shrink-0 text-muted-foreground sm:flex ${historyType("text-[12px] leading-[17px]")}`}>
                  {provider}
                </Text>
              ) : null}
            </View>
            {hint ? (
              <TooltipView
                testID={rowID ? `${rowID}-hint` : undefined}
                focusable
                accessibilityHint={hint}
                tooltip={
                  <TooltipContent side="top" class="max-w-72">
                    {hint}
                  </TooltipContent>
                }
                class="ms-auto cursor-default flex-row items-center gap-1"
              >
                {value}
                <Icon name="information" class="size-3.5 text-muted-foreground" />
              </TooltipView>
            ) : (
              <View class="ms-auto flex-row items-center">{value}</View>
            )}
          </View>
        );
      })}
    </View>
  );
}

export function UsageHistorySection(props: UsageHistorySectionProps) {
  const chosenDimension = signal<HistoryDimension>("provider");
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const providers = select(useConfigStore, (state) => state.providers);
  const modelsMetadata = select(useConfigStore, (state) => state.modelsMetadata);

  const entry = () => props.entry ?? EMPTY_ENTRY;
  const dimension = (): HistoryDimension => (props.project !== null && chosenDimension() === "project" ? "provider" : chosenDimension());

  const view = computed(() => {
    const history = entry().history;
    const project = props.project;
    const opencodeProjectID = props.opencodeProjectID ?? null;
    const projectKey =
      project === null
        ? null
        : history?.projects.find((known) => opencodeProjectID !== null && known.opencodeProjectIDs.includes(opencodeProjectID))?.key ?? project.id;
    if (!history) return null;
    const days = historyDayRange(props.range, history.days[0]?.date ?? null, new Date());
    if (!days) return null;
    const priceOf = createPriceLookup((providerID, modelID) => props.modelCost?.(providerID, modelID), modelsMetadata());
    const selected = selectHistoryDays(history, days, projectKey);
    const groups = groupHistory(selected, dimension(), priceOf);
    const totals = historyTotals(selected, priceOf);
    const metric: HistoryMetric = totals.cost + totals.estimate > 0 ? "spend" : "tokens";
    const chartKeys = chartGroupKeys(groups);
    const series = buildHistorySeries(selected, days, dimension(), chartKeys, metric, priceOf);
    return { groups, totals, metric, chartKeys, series, empty: selected.length === 0 };
  });
  const caption = () => {
    const shown = view();
    return shown && !shown.empty ? t(CAPTION_KEYS[shown.series.unit][shown.metric]) : undefined;
  };

  const groupLabel = (group: { key: string; providerID: string | null; modelID: string | null; projectKey: string | null }) => {
    if (group.key === OTHER_GROUP) return t("usageStats.history.other");
    if (group.key === UNATTRIBUTED_GROUP) return t("usageStats.history.unattributed");
    if (group.projectKey === CHATS_PROJECT_KEY) return t("usageStats.history.chats");
    if (group.projectKey !== null) return projectLabel(group.projectKey, entry().history, props.projectLabels, t("usageStats.history.noProject"));
    const provider = providers().find((candidate) => candidate.id === group.providerID);
    if (group.modelID !== null) return getProviderModelDisplayName(provider, group.modelID) || group.modelID;
    return provider?.name || group.providerID || "";
  };

  const money = (value: { cost: number; estimate: number }) => {
    if (value.cost > 0 && value.estimate > 0) {
      return t("usageStats.history.costAndEstimate", {
        cost: props.formats.cost.format(value.cost),
        estimate: props.formats.cost.format(value.estimate),
      });
    }
    if (value.estimate > 0) return t("usageStats.history.estimate", { estimate: props.formats.cost.format(value.estimate) });
    return props.formats.cost.format(value.cost);
  };

  const dimensionOptions = computed(() => DIMENSIONS.filter((option) => option !== "project" || props.project === null).map((option) => ({
    value: option,
    label: t(DIMENSION_LABEL_KEYS[option]),
  })));

  const savedTime = (timestamp: number) => (props.formatSavedTime ?? defaultSavedTime)(timestamp);

  const details = () => {
    const shown = view();
    const current = entry();
    return shown && !shown.empty ? (
      <>
        <View testID={id("card")} class="flex-col gap-3 rounded-lg border border-edge bg-surface-elevated px-3 pb-2 pt-3">
          <HistoryTotalsRow testID={id("totals")} totals={shown.totals} formats={props.formats} />
          <HistoryChart
            testID={id("chart")}
            bars={shown.series.bars}
            metric={shown.metric}
            chartKeys={shown.chartKeys}
            formats={props.formats}
            labelOf={(key) => {
              const group = shown.groups.find((candidate) => candidate.key === key);
              return group ? groupLabel(group) : t("usageStats.history.other");
            }}
            title={t("usageStats.history.title")}
          />
        </View>
        <HistoryGroupList
          testID={id("groups")}
          groups={shown.groups}
          chartKeys={shown.chartKeys}
          formats={props.formats}
          labelOf={groupLabel}
          providerOf={(group) =>
            group.modelID !== null && group.providerID !== null
              ? providers().find((candidate) => candidate.id === group.providerID)?.name || group.providerID
              : null
          }
          money={money}
        />
      </>
    ) : (
      <Text testID={id("empty")} class={`py-6 text-center text-muted-foreground ${historyType("text-[12px] leading-[17px]")}`}>
        {current.syncing && !current.history?.syncedAt ? t("usageStats.history.firstSync") : t("usageStats.history.empty")}
      </Text>
    );
  };

  const status = () => {
    const current = entry();
    return (
      <View testID={id("status")} class={`min-h-6 min-w-0 flex-row items-center gap-1.5 text-muted-foreground ${historyType("text-[12px] leading-[17px]")}`}>
        {current.syncing ? (
          <View class="min-w-0 flex-row items-center gap-1.5" accessibilityLiveRegion="polite">
            <LiveAnnouncement message={t("usageStats.history.syncing")} />
            <Spinner class="size-3 shrink-0" />
            <Text class="truncate">{t("usageStats.history.syncing")}</Text>
          </View>
        ) : current.error ? (
          <View role="alert" class="min-w-0">
            <LiveAnnouncement message={t("usageStats.history.syncFailed", { error: current.error })} />
            <Text class="truncate text-status-error" tooltip={rowTooltip(current.error)}>{t("usageStats.history.syncFailed", { error: current.error })}</Text>
          </View>
        ) : current.history?.syncedAt ? (
          <Text class="min-w-0 flex-1 truncate">{t("usageStats.history.saved", { time: savedTime(current.history.syncedAt) })}</Text>
        ) : null}
      </View>
    );
  };

  return (
    <Section
      testID={props.testID}
      title={t("usageStats.history.title")}
      subtitle={caption()}
      actions={
        <SettingsChipGroup
          testID={id("dimension")}
          value={dimension()}
          onChange={(next: HistoryDimension) => chosenDimension.set(next)}
          accessibilityLabel={t("usageStats.history.groupBy")}
          options={dimensionOptions()}
        />
      }
    >
      <>
        {details}
        {status}
      </>
    </Section>
  );
}

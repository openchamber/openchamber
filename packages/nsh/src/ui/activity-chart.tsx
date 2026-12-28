import { signal, Text, untracked, View } from "nsh";
import { Bar, Grid, Plot } from "nsh/base/plot";
import type { UsageTokenEntry } from "@/components/views/usage/usageStatsStore";
import { parseDay } from "@/components/views/usage/usageStatsFormat";
import { activityAxisScale, bucketWindowKey, buildActivitySeries } from "@/components/views/usage/usageStatsModel";
import type { ActivityBar } from "@/components/views/usage/usageStatsModel";
import type { UsageStats } from "@/lib/opencode/session-stats";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { memo } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { Button } from "./button";
import { LiveAnnouncement } from "./live-announcement";
import { rowTooltip } from "./row-tooltip";
import { SettingsChipGroup } from "./settings-section";
import { Spinner } from "./spinner";
import { touchType } from "../host/touch-type";
import { Section } from "./usage-stats-section";
import { scaled } from "./root-size";

type ActivityMetric = "steps" | "tokens";

const ACTIVITY_METRICS: readonly ActivityMetric[] = ["steps", "tokens"];

const ACTIVITY_METRIC_LABEL_KEYS = {
  steps: "usageStats.activity.bySteps",
  tokens: "usageStats.activity.byTokens",
} as const satisfies Record<ActivityMetric, I18nKey>;

const ACTIVITY_CAPTION_KEYS = {
  day: { steps: "usageStats.activity.captionDaily", tokens: "usageStats.activity.captionDailyTokens" },
  week: { steps: "usageStats.activity.captionWeekly", tokens: "usageStats.activity.captionWeeklyTokens" },
} as const satisfies Record<"day" | "week", Record<ActivityMetric, I18nKey>>;

const CHART_HEIGHT = 128;
const axisLineHeight = () => touchType() ? 23 : 17;
const BAND_PADDING_INNER = 0.04;
const BAR_CORNERS = { topLeft: 2, topRight: 2 } as const;

export type ActivityBarState = "loaded" | "loading" | "failed";

type NumberFormatter = { format: (value: number) => string };

export type ActivityFormats = {
  integer: NumberFormatter;
  compact: NumberFormatter;
  day: { format: (date: Date) => string };
};

export type ActivityTokenState = {
  entries: ReadonlyMap<string, UsageTokenEntry>;
  loaded: number;
  failed: number;
  total: number;
  loading: boolean;
  error: string | null;
  retry: () => void;
};

export type ActivityChartProps = {
  stats: UsageStats;
  timeZone: string;
  formats: ActivityFormats;
  projectDirectory: string | null;
  activityTokens?: (buckets: { from: number; to: number }[], projectDirectory: string | null, timeZone: string, enabled: boolean) => ActivityTokenState;
  useLiveActivityTokens?: ActivityChartProps["activityTokens"];
  testID?: string;
};

const NO_TOKENS = (buckets: { from: number; to: number }[]): ActivityTokenState => ({
  entries: new Map(),
  loaded: 0,
  failed: 0,
  total: buckets.length,
  loading: false,
  error: null,
  retry: () => undefined,
});

export type ActivityPlotRow = { filled: number | null; empty: number | null; pending: number | null; failed: number | null };

export type ActivityPlotModel = { rows: ActivityPlotRow[]; domain: [number, number]; ticks: number[] };

const NO_BAR = { filled: null, empty: null, pending: null, failed: null } as const satisfies ActivityPlotRow;

export function activityPlotModel(values: readonly { state: ActivityBarState; value: number }[], scale: { top: number; ticks: number[] } | null): ActivityPlotModel {
  const top = scale && scale.top > 0 ? scale.top : 1;
  const rows = values.map(({ state, value }): ActivityPlotRow => {
    if (state === "loading") return { ...NO_BAR, pending: top * 0.08 };
    if (state === "failed") return { ...NO_BAR, failed: top * 0.08 };
    if (value <= 0 || !scale || scale.top <= 0) return { ...NO_BAR, empty: top / scaled(CHART_HEIGHT) };
    return { ...NO_BAR, filled: Math.max(top * 0.04, value) };
  });
  return { rows, domain: [0, top], ticks: scale?.ticks ?? [] };
}

export function ActivityChart(props: ActivityChartProps) {
  const metric = signal<ActivityMetric>("steps");
  const active = signal<number | null>(null);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const readSeries = memo(() => buildActivitySeries(props.stats));
  const buckets = memo(() => readSeries().bars.map((bar) => ({ from: bar.from, to: bar.to })));
  const readLiveTokens = untracked(() => props.useLiveActivityTokens);
  const liveTokens = readLiveTokens && useHook(() => readLiveTokens(buckets(), props.projectDirectory, props.timeZone, metric() === "tokens"));
  const dateLabels = memo(() => {
    const { bars } = readSeries();
    const first = bars[0];
    const last = bars.at(-1);
    if (!first || !last) return null;
    const { day } = props.formats;
    return { first: day.format(parseDay(first.start)), last: day.format(parseDay(last.end)) };
  });

  const model = memo(() => {
    const { formats } = props;
    const currentMetric = metric();
    const series = readSeries();
    const tokenState = liveTokens?.()
      ?? props.activityTokens?.(buckets(), props.projectDirectory, props.timeZone, currentMetric === "tokens")
      ?? NO_TOKENS(buckets());
    const weekly = series.unit === "week";
    const title = t(weekly ? "usageStats.activity.titleWeekly" : "usageStats.activity.titleDaily");
    const caption = t(ACTIVITY_CAPTION_KEYS[weekly ? "week" : "day"][currentMetric]);
    const labelFor = (bar: ActivityBar) =>
      bar.start === bar.end
        ? formats.day.format(parseDay(bar.start))
        : `${formats.day.format(parseDay(bar.start))} – ${formats.day.format(parseDay(bar.end))}`;
    const tokensOf = (bar: ActivityBar) => tokenState.entries.get(bucketWindowKey(bar.from, bar.to))?.tokens ?? null;
    const barState = (bar: ActivityBar): ActivityBarState => {
      if (currentMetric === "steps") return "loaded";
      const entry = tokenState.entries.get(bucketWindowKey(bar.from, bar.to));
      if (entry?.tokens) return "loaded";
      if (entry?.error) return "failed";
      return "loading";
    };
    const valueOf = (bar: ActivityBar): number => (currentMetric === "steps" ? bar.steps : tokensOf(bar)?.total ?? 0);
    const integerAxis = currentMetric === "steps";
    const hasValues = integerAxis || tokenState.loaded > 0;
    const max = Math.max(0, ...series.bars.map(valueOf));
    const scale = hasValues ? activityAxisScale(max, integerAxis) : null;
    const plot = activityPlotModel(series.bars.map((bar) => ({ state: barState(bar), value: valueOf(bar) })), scale);
    const describe = (bar: ActivityBar) => {
      const state = barState(bar);
      if (state === "loading") return t("usageStats.activity.tokenBarLoading", { date: labelFor(bar) });
      if (state === "failed") return t("usageStats.activity.tokenBarFailed", { date: labelFor(bar) });
      return currentMetric === "steps"
        ? t("usageStats.activity.barLabel", { date: labelFor(bar), count: formats.integer.format(bar.steps) })
        : t("usageStats.activity.tokenBarLabel", { date: labelFor(bar), count: formats.compact.format(tokensOf(bar)?.total ?? 0) });
    };
    const count = series.bars.length;
    const hoverValue = () => {
      const now = active();
      const bar = now === null ? undefined : series.bars[now];
      return now !== null && bar ? { min: 0, max: count - 1, now, text: describe(bar) } : null;
    };
    const tooltip = () => {
      const now = active();
      const bar = now === null ? undefined : series.bars[now];
      if (!bar) return null;
      const tokens = currentMetric === "tokens" ? tokensOf(bar) : null;
      return (
        <View
          testID={id("tooltip")}
          class="w-max max-w-56 rounded-xl border border-edge bg-oc-glass-tooltip px-3 py-1.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-surface-elevated-foreground"
        >
          <Text>{describe(bar)}</Text>
          {tokens ? (
            <Text class="mt-0.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {t("usageStats.metric.tokensBreakdown", {
                input: formats.compact.format(tokens.input),
                output: formats.compact.format(tokens.output + tokens.reasoning),
                cache: formats.compact.format(tokens.cacheRead + tokens.cacheWrite),
              })}
            </Text>
          ) : null}
        </View>
      );
    };
    const tickLabel = (tick: number) => (integerAxis ? formats.integer.format(tick) : formats.compact.format(tick));
    const gridLines = plot.ticks.filter((tick) => tick !== 0);
    const axisFraction = (tick: number) => (plot.domain[1] > 0 ? tick / plot.domain[1] : 0);
    const labelTop = (tick: number) => {
      const top = (1 - axisFraction(tick)) * scaled(CHART_HEIGHT);
      if (tick === plot.domain[1]) return top;
      if (tick === 0) return top - axisLineHeight();
      return top - axisLineHeight() / 2;
    };
    const bandStep = count > 0 ? 100 / Math.max(1, count - BAND_PADDING_INNER) : 0;
    const bandStart = (100 - bandStep * (count - BAND_PADDING_INNER)) / 2;
    const failedMarks = () => plot.rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.failed !== null)
      .map(({ index }) => (
        <View
          class="pointer-events-none absolute bottom-0"
          style={{ left: `${bandStart + index * bandStep}%`, width: `${(1 - BAND_PADDING_INNER) * bandStep}%`, height: "8%" }}
        >
          <View class="h-full w-full rounded-t-[2px] border border-dashed border-status-error" />
        </View>
      ));
    const progressText = t("usageStats.activity.tokensProgress", {
      loaded: formats.integer.format(tokenState.loaded),
      total: formats.integer.format(tokenState.total),
    });
    const partialText = t("usageStats.activity.tokensPartial", {
      failed: formats.integer.format(tokenState.failed),
      total: formats.integer.format(tokenState.total),
    });
    const showProgress = currentMetric === "tokens" && tokenState.loading;
    const showPartial = !showProgress && currentMetric === "tokens" && tokenState.failed > 0;

    return {
      currentMetric, tokenState, title, caption, plot, hoverValue, tooltip,
      tickLabel, gridLines, labelTop, failedMarks, progressText, partialText, showProgress, showPartial,
    };
  });

  return (
    <Section
      testID={props.testID}
      title={model().title}
      subtitle={model().caption}
      actions={
        <SettingsChipGroup
          value={model().currentMetric}
          onChange={(next: ActivityMetric) => metric.set(next)}
          accessibilityLabel={t("usageStats.activity.metric")}
          options={ACTIVITY_METRICS.map((option) => ({ value: option, label: t(ACTIVITY_METRIC_LABEL_KEYS[option]) }))}
        />
      }
    >
      <>
        <View testID={id("card")} style={{ direction: "ltr" }} class="rounded-lg border border-edge bg-surface-elevated px-3 pb-2 pt-3">
          <View class="h-32 flex-row gap-2">
            <View class="relative w-12 shrink-0" accessibilityElementsHidden>
              {model().plot.ticks.map((tick) => (
                <Text
                  testID={id(`tick-${tick}`)}
                  class={`absolute end-0 tabular-nums text-muted-foreground ${touchType() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]"}`}
                  style={{ top: model().labelTop(tick) }}
                >
                  {model().tickLabel(tick)}
                </Text>
              ))}
            </View>
            <Plot
              testID={id("bars")}
              data={model().plot.rows}
              xScale={{ type: "band", paddingInner: BAND_PADDING_INNER, paddingOuter: 0 }}
              yScale={{ type: "linear", domain: model().plot.domain }}
              accessibilityLabel={model().title}
              accessibilityValue={model().hoverValue()}
              onHoverChange={({ index }) => active.set(index)}
              tooltipPlacement="top"
              tooltipOffset={6}
              tooltipContent={model().tooltip}
              class="h-32 min-w-0 flex-1 rounded-sm focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"
            >
              {model().plot.ticks.length > 0 ? <Grid y={[0]} class="stroke-edge opacity-70" /> : null}
              {model().gridLines.length > 0 ? <Grid y={model().gridLines} class="stroke-edge opacity-40" /> : null}
              <Bar<ActivityPlotRow> value="filled" stack="activity" cornerRadii={BAR_CORNERS} inactiveOpacity={0.4} class="fill-chart-1" />
              <Bar<ActivityPlotRow> value="empty" stack="activity" cornerRadii={BAR_CORNERS} inactiveOpacity={0.4} class="fill-edge" />
              <Bar<ActivityPlotRow> value="pending" stack="activity" cornerRadii={BAR_CORNERS} inactiveOpacity={0.4} class="fill-edge" />
              <Bar<ActivityPlotRow>
                value="failed"
                stack="activity"
                cornerRadii={BAR_CORNERS}
                inactiveOpacity={0.4}
                class="fill-none stroke-status-error"
                style={{ strokeDasharray: "3 2" }}
              />
              {model().failedMarks()}
            </Plot>
          </View>
          {dateLabels() ? (
            <View class="mt-1.5 flex-row gap-2">
              <View class="w-12 shrink-0" accessibilityElementsHidden />
              <View class={`flex-1 flex-row justify-between gap-2 text-muted-foreground ${touchType() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]"}`}>
                <Text testID={id("first-day")}>{dateLabels()?.first}</Text>
                <Text testID={id("last-day")}>{dateLabels()?.last}</Text>
              </View>
            </View>
          ) : null}
        </View>
        <View testID={id("status")} class="min-h-6 flex-row flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          <LiveAnnouncement message={model().showProgress ? model().progressText : model().showPartial ? model().partialText : null} />
          {model().showProgress ? (
            <View class="flex-row items-center gap-1.5" accessibilityLiveRegion="polite">
              <Spinner class="size-3" />
              <Text>{model().progressText}</Text>
            </View>
          ) : model().showPartial ? (
            <View role="alert" class="flex-row flex-wrap items-center gap-x-2 gap-y-1">
              <Text testID={id("partial")} class="text-status-error" tooltip={rowTooltip(model().tokenState.error)}>
                {model().partialText}
              </Text>
              <Button testID={id("retry")} variant="link" size="xs" onPress={model().tokenState.retry} label={t("usageStats.error.retry")} />
            </View>
          ) : null}
        </View>
      </>
    </Section>
  );
}

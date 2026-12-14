import { signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import { Popover } from "nsh/base";
import type { UsageStatsEntry, UsageToolsEntry } from "@/components/views/usage/usageStatsStore";
import { useActivityTokens } from "@/hooks/useActivityTokens";
import { parseDay } from "@/components/views/usage/usageStatsFormat";
import {
  USAGE_RANGES,
  averagePer,
  cacheHitRate,
  costPerMillionTokens,
  isEmptyReport,
  isPresetRange,
  isSameLocalDay,
  isValidCustomRange,
  localDateKey,
  projectDisplayName,
  reasoningShare,
  tokenSegments,
  toolSuccessRate,
} from "@/components/views/usage/usageStatsModel";
import type { TokenSegmentKey, UsageCustomRange, UsagePresetRange, UsageRange } from "@/components/views/usage/usageStatsModel";
import type { ProjectEntry } from "@/lib/api/types";
import { getProviderModelDisplayName } from "@/lib/modelDisplay";
import type { UsageModel, UsageStats } from "@/lib/opencode/session-stats";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { currentIntlLocale, t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { DateTimeFormat, NumberFormat } from "../lib/i18n/intl";
import { useProjectsInSidebarOrder } from "../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { memo, select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { ActivityChart } from "./activity-chart";
import type { ActivityChartProps } from "./activity-chart";
import { Button } from "./button";
import { phoneSurface } from "../host/phone-surface";
import { cx } from "./class-names";
import { DatePicker } from "./date-time/date-time";
import { DROPDOWN_MENU_POPUP_CLASS } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { announcementText, LiveAnnouncement } from "./live-announcement";
import { ProviderLogo } from "./provider-logo";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { SettingsChipGroup } from "./settings-section";
import { TooltipContent } from "./tooltip";
import { UsageHistorySection } from "./usage-history-section";
import type { UsageHistorySectionProps } from "./usage-history-section";
import { Section } from "./usage-stats-section";
import { usageStatsData } from "./usage-stats-data";

const ALL_PROJECTS = "__all__";
const CUSTOM_RANGE = "custom";

const TOKEN_SEGMENT_CLASSES = {
  input: "bg-chart-1",
  output: "bg-chart-2",
  cacheRead: "bg-chart-3",
  cacheWrite: "bg-chart-4",
} as const satisfies Record<TokenSegmentKey, string>;

const TOKEN_SEGMENT_LABEL_KEYS = {
  input: "usageStats.tokens.input",
  output: "usageStats.tokens.output",
  cacheRead: "usageStats.tokens.cacheRead",
  cacheWrite: "usageStats.tokens.cacheWrite",
} as const satisfies Record<TokenSegmentKey, I18nKey>;

const RANGE_LABEL_KEYS = {
  "1d": "usageStats.range.1d",
  "7d": "usageStats.range.7d",
  "30d": "usageStats.range.30d",
  "90d": "usageStats.range.90d",
  all: "usageStats.range.all",
} as const satisfies Record<UsagePresetRange, I18nKey>;

const CHIP_SELECTED = "rounded-md font-normal bg-surface-background text-foreground hover:bg-surface-background dark:bg-surface-elevated dark:hover:bg-surface-elevated";
const CHIP_IDLE = "rounded-md font-normal text-muted-foreground hover:bg-transparent hover:text-foreground";

const TILE = "min-w-0 flex-col gap-0.5 rounded-lg border border-edge bg-surface-elevated px-3 py-2.5";

type NumberFormatter = { format: (value: number) => string };

type ViewFormats = {
  integer: NumberFormatter;
  compact: NumberFormatter;
  decimal: NumberFormatter;
  percent: NumberFormatter;
  cost: NumberFormatter;
  costCompact: NumberFormatter;
  day: { format: (date: Date) => string };
  milliseconds: NumberFormatter;
  seconds: NumberFormatter;
  wholeSeconds: NumberFormatter;
  minutes: NumberFormatter;
};

const createFormats = (locale: string): ViewFormats => ({
  integer: new NumberFormat(locale),
  compact: new NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }),
  decimal: new NumberFormat(locale, { maximumFractionDigits: 1 }),
  percent: new NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }),
  cost: new NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: 2 }),
  costCompact: new NumberFormat(locale, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }),
  day: new DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
  milliseconds: new NumberFormat(locale, { style: "unit", unit: "millisecond", unitDisplay: "short", maximumFractionDigits: 0 }),
  seconds: new NumberFormat(locale, { style: "unit", unit: "second", unitDisplay: "short", maximumFractionDigits: 1 }),
  wholeSeconds: new NumberFormat(locale, { style: "unit", unit: "second", unitDisplay: "short", maximumFractionDigits: 0 }),
  minutes: new NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short", maximumFractionDigits: 0 }),
});

const defaultUpdatedAt = (timestamp: number): string =>
  isSameLocalDay(timestamp, Date.now())
    ? new DateTimeFormat(currentIntlLocale(), { hour: "numeric", minute: "2-digit" }).format(new Date(timestamp))
    : new DateTimeFormat(currentIntlLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(timestamp));

export type UsageToolsState = { entry: UsageToolsEntry | undefined; load: () => void };

type UsageStatsContentProps = {
  projects: readonly ProjectEntry[];
  range: UsageRange;
  lastCustom: UsageCustomRange | null;
  onChoosePreset: (range: UsagePresetRange) => void;
  onApplyCustom: (range: UsageCustomRange) => void;
  project?: ProjectEntry | null;
  onProjectChange?: (id: string) => void;
  entry: UsageStatsEntry | undefined;
  onRefresh: () => void;
  tools: UsageToolsState;
  onRefreshHistory: () => void;
  history?: Pick<UsageHistorySectionProps, "entry" | "opencodeProjectID" | "modelCost" | "formatSavedTime">;
  useLiveActivityTokens?: ActivityChartProps["useLiveActivityTokens"];
  formatUpdatedAt?: (timestamp: number) => string;
  testID?: string;
};

function StatTile(props: { label: string; value: string; hint?: string; testID?: string }) {
  const detailClass = () => cx(
    "truncate whitespace-nowrap text-muted-foreground",
    phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]",
  );
  return () => (
    <View testID={props.testID} class={TILE}>
      <Text class={detailClass()}>{props.label}</Text>
      <Text class="truncate whitespace-nowrap text-[20px] leading-[28px] font-semibold tabular-nums text-foreground">{props.value}</Text>
      {props.hint ? <Text class={detailClass()}>{props.hint}</Text> : null}
    </View>
  );
}

function CustomRangeChip(props: {
  range: UsageCustomRange | null;
  selected: boolean;
  dayFormat: { format: (date: Date) => string };
  onApply: (range: UsageCustomRange) => void;
  testID?: string;
}) {
  const open = signal(false);
  const draft = signal<UsageCustomRange>({ start: "", end: "" });
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const range = props.range;
    const label =
      props.selected && range
        ? range.start === range.end
          ? props.dayFormat.format(parseDay(range.start))
          : `${props.dayFormat.format(parseDay(range.start))} – ${props.dayFormat.format(parseDay(range.end))}`
        : t("usageStats.range.custom");
    const current = draft();
    return (
      <Popover
        open={open()}
        onOpenChange={({ open: next }) => {
          if (next) {
            const today = localDateKey(new Date());
            draft.set(range ?? { start: today, end: today });
          }
          open.set(next);
        }}
        placement="bottom"
        align="start"
        offset={6}
        margin={8}
        popupClass={`${DROPDOWN_MENU_POPUP_CLASS} w-fit flex-col gap-3 p-3 backdrop-saturate-[124%] dark:backdrop-saturate-[116%]`}
        popupStyle={phoneSurface() ? { minWidth: Math.min(360, windowSize().width - 32), maxWidth: Math.max(0, windowSize().width - 32) } : undefined}
        trigger={
          <Button testID={props.testID} variant="ghost" size="sm" pressed={props.selected} class={props.selected ? CHIP_SELECTED : CHIP_IDLE}>
            <Text>{label}</Text>
          </Button>
        }
      >
        <View testID={id("popup")} accessibilityLabel={t("usageStats.range.custom")} class="flex-col gap-3">
          <View class={phoneSurface() ? "flex-col gap-3" : "flex-row flex-wrap gap-3"}>
            <View class="flex-col gap-1">
              <Text class={cx("text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{t("usageStats.range.customStart")}</Text>
              <DatePicker
                testID={id("start")}
                value={current.start}
                onChange={(start) => draft.set({ ...draft(), start })}
                placeholder={t("usageStats.range.customPick")}
                ariaLabel={t("usageStats.range.customStart")}
                triggerClass={phoneSurface() ? "h-9 min-h-9 text-[16px] leading-[23px]" : undefined}
              />
            </View>
            <View class="flex-col gap-1">
              <Text class={cx("text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{t("usageStats.range.customEnd")}</Text>
              <DatePicker
                testID={id("end")}
                value={current.end}
                onChange={(end) => draft.set({ ...draft(), end })}
                placeholder={t("usageStats.range.customPick")}
                ariaLabel={t("usageStats.range.customEnd")}
                triggerClass={phoneSurface() ? "h-9 min-h-9 text-[16px] leading-[23px]" : undefined}
              />
            </View>
          </View>
          <View class="min-h-8 flex-row items-center gap-3">
            <LiveAnnouncement message={current.end < current.start ? t("usageStats.range.customEndBeforeStart") : null} />
            <Text accessibilityLiveRegion="polite" class={cx("min-w-0 flex-1 text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>
              {current.end < current.start ? t("usageStats.range.customEndBeforeStart") : ""}
            </Text>
            <Button
              testID={id("apply")}
              size="sm"
              class="shrink-0"
              disabled={!isValidCustomRange(current)}
              onPress={() => {
                props.onApply(current);
                open.set(false);
              }}
              label={t("usageStats.range.customApply")}
            />
          </View>
        </View>
      </Popover>
    );
  };
}

function TokenComposition(props: { stats: UsageStats; formats: ViewFormats; testID?: string }) {
  return () => {
    const { stats, formats } = props;
    const segments = tokenSegments(stats.tokens);
    if (stats.tokens.total <= 0) return null;
    return (
      <Section testID={props.testID} title={t("usageStats.tokens.title")}>
        <View class="flex-col gap-2.5 rounded-lg border border-edge bg-surface-elevated px-3 py-3">
          <View class="h-2.5 w-full flex-row overflow-hidden rounded-full" accessibilityElementsHidden>
            {segments
              .filter((segment) => segment.value > 0)
              .map((segment) => (
                <View class={cx("h-full", TOKEN_SEGMENT_CLASSES[segment.key])} style={{ width: `${(segment.value / stats.tokens.total) * 100}%` }} />
              ))}
          </View>
          <View class="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
            {segments.map((segment) => (
              <View class="min-w-0 flex-row items-center gap-1.5">
                <View class={cx("size-2 shrink-0 rounded-full", TOKEN_SEGMENT_CLASSES[segment.key])} accessibilityElementsHidden />
                <Text class={cx("min-w-0 shrink truncate whitespace-nowrap text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{t(TOKEN_SEGMENT_LABEL_KEYS[segment.key])}</Text>
                <Text class={cx("ms-auto shrink-0 tabular-nums text-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>
                  {t("usageStats.tokens.legendValue", {
                    value: formats.compact.format(segment.value),
                    share: formats.percent.format(segment.value / stats.tokens.total),
                  })}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </Section>
    );
  };
}

function EfficiencyTiles(props: { stats: UsageStats; formats: ViewFormats; testID?: string }) {
  return () => {
    const { stats, formats } = props;
    const hitRate = cacheHitRate(stats.tokens);
    const costPerSession = averagePer(stats.cost, stats.sessions);
    const perMillion = costPerMillionTokens(stats.cost, stats.tokens.total);
    const tokensPerSession = averagePer(stats.tokens.total, stats.sessions);
    const stepsPerSession = averagePer(stats.steps, stats.sessions);
    const reasoning = reasoningShare(stats.tokens);
    return (
      <Section testID={props.testID} title={t("usageStats.efficiency.title")}>
        <View class="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <StatTile label={t("usageStats.efficiency.cacheHitRate")} value={hitRate === null ? "—" : formats.percent.format(hitRate)} />
          <StatTile label={t("usageStats.efficiency.costPerSession")} value={costPerSession === null ? "—" : formats.cost.format(costPerSession)} />
          <StatTile label={t("usageStats.efficiency.costPerMillion")} value={perMillion === null ? "—" : formats.cost.format(perMillion)} />
          <StatTile label={t("usageStats.efficiency.tokensPerSession")} value={tokensPerSession === null ? "—" : formats.compact.format(tokensPerSession)} />
          <StatTile label={t("usageStats.efficiency.stepsPerSession")} value={stepsPerSession === null ? "—" : formats.decimal.format(stepsPerSession)} />
          <StatTile label={t("usageStats.efficiency.reasoningShare")} value={reasoning === null ? "—" : formats.percent.format(reasoning)} />
        </View>
      </Section>
    );
  };
}

const formatDuration = (ms: number, formats: ViewFormats): string => {
  if (ms < 1000) return formats.milliseconds.format(Math.round(ms));
  const seconds = ms / 1000;
  if (seconds < 60) return formats.seconds.format(seconds);
  return `${formats.minutes.format(Math.floor(seconds / 60))} ${formats.wholeSeconds.format(Math.round(seconds % 60))}`;
};

function ToolsSection(props: { state: UsageToolsState; formats: ViewFormats; testID?: string }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const { state, formats } = props;
    const tools = state.entry?.tools ?? null;
    if (!tools || tools.mode === "none") {
      const loading = state.entry?.loading ?? false;
      const error = state.entry?.error ?? null;
      return (
        <Section testID={props.testID} title={t("usageStats.tools.title")} caption={t("usageStats.tools.caption")}>
          {error && !loading ? (
            <View role="alert" class="flex-col items-start gap-2">
              <LiveAnnouncement message={announcementText(t("usageStats.tools.loadFailed"), error)} />
              <Text class={cx("text-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{t("usageStats.tools.loadFailed")}</Text>
              <Text class={cx("max-w-md text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{error}</Text>
              <Button testID={id("retry")} variant="outline" size="sm" onPress={state.load} label={t("usageStats.error.retry")} />
            </View>
          ) : (
            <View class="items-start">
              <Button testID={id("load")} variant="outline" size="sm" onPress={state.load} disabled={loading}>
                {loading ? <Icon name="loader-4" class="size-4 animate-spin motion-reduce:animate-none" /> : null}
                <Text>{t("usageStats.tools.load")}</Text>
              </Button>
            </View>
          )}
        </Section>
      );
    }
    const successRate = toolSuccessRate(tools.totals);
    const rows = tools.mode === "detail" ? tools.usage.filter((tool) => tool.calls > 0).slice(0, 8) : [];
    return (
      <Section testID={props.testID} title={t("usageStats.tools.title")}>
        <>
          <View class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatTile label={t("usageStats.tools.calls")} value={formats.integer.format(tools.totals.calls)} />
            <StatTile label={t("usageStats.tools.successRate")} value={successRate === null ? "—" : formats.percent.format(successRate)} />
            <StatTile label={t("usageStats.tools.failed")} value={formats.integer.format(tools.totals.failed)} />
            <StatTile label={t("usageStats.tools.unfinished")} value={formats.integer.format(tools.totals.unfinished)} />
          </View>
          {rows.length > 0 ? (
            <View class="flex-col gap-2.5 rounded-lg border border-edge bg-surface-elevated px-3 py-3">
              {rows.map((tool, index) => (
                <View testID={id(`row-${index}`)} class="min-w-0 flex-col gap-1">
                  <View class="min-w-0 flex-row items-baseline gap-2">
                    <Text class={cx("min-w-0 flex-1 truncate whitespace-nowrap font-mono text-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{tool.name}</Text>
                    <Text class={cx("shrink-0 tabular-nums text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>
                      {tool.durationP50 !== null
                        ? t("usageStats.tools.rowStats", { count: formats.integer.format(tool.calls), duration: formatDuration(tool.durationP50, formats) })
                        : t("usageStats.tools.rowStatsNoDuration", { count: formats.integer.format(tool.calls) })}
                    </Text>
                  </View>
                  <View class="h-1.5 w-full flex-row overflow-hidden rounded-full bg-edge" accessibilityElementsHidden>
                    {tool.succeeded > 0 ? <View class="h-full bg-status-success" style={{ width: `${(tool.succeeded / tool.calls) * 100}%` }} /> : null}
                    {tool.failed > 0 ? <View class="h-full bg-status-error" style={{ width: `${(tool.failed / tool.calls) * 100}%` }} /> : null}
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </>
      </Section>
    );
  };
}

type ModelDimension = "tokens" | "cost" | "steps";
const MODEL_DIMENSIONS: readonly ModelDimension[] = ["tokens", "cost", "steps"];
const MODEL_DIMENSION_LABEL_KEYS = {
  tokens: "usageStats.models.byTokens",
  cost: "usageStats.models.byCost",
  steps: "usageStats.models.bySteps",
} as const satisfies Record<ModelDimension, I18nKey>;

function ModelUsage(props: { models: UsageModel[]; formats: ViewFormats; testID?: string }) {
  const dimension = signal<ModelDimension>("tokens");
  const providers = () => useConfigStore((state) => state.providers);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const { models, formats } = props;
    const current = dimension();
    const providerList = providers();
    const valueOf = (model: UsageModel): number => (current === "tokens" ? model.tokens.total : current === "cost" ? model.cost : model.steps);
    const ranked = [...models].sort((a, b) => valueOf(b) - valueOf(a));
    const max = ranked.reduce((peak, model) => Math.max(peak, valueOf(model)), 0);
    return (
      <Section
        testID={props.testID}
        title={t("usageStats.models.title")}
        actions={
          models.length > 0 ? (
            <SettingsChipGroup
              value={current}
              onChange={(next: ModelDimension) => dimension.set(next)}
              accessibilityLabel={t("usageStats.models.compareBy")}
              options={MODEL_DIMENSIONS.map((option) => ({ value: option, label: t(MODEL_DIMENSION_LABEL_KEYS[option]) }))}
            />
          ) : undefined
        }
      >
        {models.length === 0 ? (
          <Text class={cx("text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{t("usageStats.models.empty")}</Text>
        ) : (
          <View class="flex-col gap-3">
            {ranked.map((model, index) => {
              const provider = providerList.find((entry) => entry.id === model.providerID);
              const providerName = provider?.name || model.providerID;
              const name = getProviderModelDisplayName(provider, model.modelID) || model.modelID;
              const share = max > 0 ? (valueOf(model) / max) * 100 : 0;
              return (
                <View testID={id(`row-${index}`)} class="min-w-0 flex-col gap-1">
                  <View class="min-w-0 flex-row items-center gap-2">
                    <ProviderLogo providerId={model.providerID} alt={providerName} class="size-4 shrink-0" />
                    <View class="min-w-0 flex-1 flex-row items-baseline gap-1.5 overflow-hidden">
                      <Text class={cx("min-w-0 shrink truncate whitespace-nowrap text-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]")}>{name}</Text>
                      {model.variant ? <Text class={cx("shrink-0 text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{model.variant}</Text> : null}
                      <Text class={cx("hidden shrink-0 text-muted-foreground sm:flex", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{providerName}</Text>
                    </View>
                    <Text class={cx("shrink-0 tabular-nums text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>
                      {current === "steps"
                        ? `${formats.integer.format(model.steps)} · ${formats.cost.format(model.cost)}`
                        : `${formats.compact.format(model.tokens.total)} · ${formats.cost.format(model.cost)}`}
                    </Text>
                  </View>
                  <View class="h-1.5 w-full flex-row overflow-hidden rounded-full bg-edge" accessibilityElementsHidden>
                    {current === "tokens" ? (
                      <View class="h-full flex-row" style={{ width: `${share}%` }}>
                        {tokenSegments(model.tokens)
                          .filter((segment) => segment.value > 0)
                          .map((segment) => (
                            <View class={cx("h-full", TOKEN_SEGMENT_CLASSES[segment.key])} style={{ width: `${(segment.value / model.tokens.total) * 100}%` }} />
                          ))}
                      </View>
                    ) : share > 0 ? (
                      <View class="h-full bg-chart-1" style={{ width: `${share}%` }} />
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Section>
    );
  };
}

export function UsageStatsView() {
  const projects = select(useProjectsStore, (store) => store.projects);
  const ordered = useHook(() => useProjectsInSidebarOrder(projects()));
  const projectChoice = signal<string>(ALL_PROJECTS);
  const project = memo(() => ordered().find(({ id }) => id === projectChoice()) ?? null);
  const data = usageStatsData(() => project()?.path ?? null);

  return (
    <UsageStatsContent
      projects={ordered()}
      project={project()}
      onProjectChange={projectChoice.set}
      range={data().range}
      lastCustom={data().lastCustom}
      onChoosePreset={data().choosePreset}
      onApplyCustom={data().applyCustom}
      entry={data().entry}
      onRefresh={data().refresh}
      tools={data().tools}
      onRefreshHistory={data().refreshHistory}
      history={data().history}
      formatUpdatedAt={data().formatUpdatedAt}
      useLiveActivityTokens={useActivityTokens}
    />
  );
}

export function UsageStatsContent(props: UsageStatsContentProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  return () => {
    const formats = createFormats(currentIntlLocale());
    const { projects, range, entry, tools } = props;
    const selectedProject = props.project ?? null;
    const projectDirectory = selectedProject?.path ?? null;
    const stats = entry?.stats ?? null;
    const loading = entry?.loading ?? true;
    const refreshAll = () => {
      props.onRefresh();
      props.onRefreshHistory();
    };
    const projectLabels = projects.map((project) => ({ id: project.id, label: projectDisplayName(project) }));
    const history: JSX.Element = (
      <UsageHistorySection
        testID={id("history")}
        range={range}
        project={selectedProject ? { id: selectedProject.id, path: selectedProject.path } : null}
        projectLabels={projectLabels}
        formats={formats}
        {...props.history}
      />
    );
    const formatUpdated = props.formatUpdatedAt ?? defaultUpdatedAt;
    const today = range === "1d";
    const cache = stats ? stats.tokens.cacheRead + stats.tokens.cacheWrite : 0;

    return (
      <ScrollableOverlay testID={props.testID} outerClass="h-full" disableHorizontal>
        <View class="mx-auto w-full max-w-4xl flex-col gap-5 px-4 py-4 sm:px-6">
          <View class="flex-row flex-wrap items-center gap-x-4 gap-y-2">
            <SettingsChipGroup
              value={isPresetRange(range) ? range : CUSTOM_RANGE}
              onChange={(next: string) => {
                const preset = USAGE_RANGES.find((option) => option === next);
                if (preset) props.onChoosePreset(preset);
              }}
              accessibilityLabel={t("usageStats.range.label")}
              options={USAGE_RANGES.map((option) => ({ value: option, label: t(RANGE_LABEL_KEYS[option]) }))}
            >
              <CustomRangeChip
                testID={id("custom-range")}
                range={isPresetRange(range) ? props.lastCustom : range}
                selected={!isPresetRange(range)}
                dayFormat={formats.day}
                onApply={props.onApplyCustom}
              />
            </SettingsChipGroup>
            <Select
              testID={id("scope")}
              label={t("usageStats.scope.label")}
              value={selectedProject ? selectedProject.id : ALL_PROJECTS}
              onValueChange={(value) => props.onProjectChange?.(value)}
              align="start"
              popover={phoneSurface()}
              triggerClass={phoneSurface() ? "h-9 min-w-0 max-w-64 text-[16px] leading-[23px]" : "w-fit min-w-[140px] max-w-64"}
              options={[
                { value: ALL_PROJECTS, title: t("usageStats.scope.all") },
                ...projects.map((project) => ({ value: project.id, title: projectDisplayName(project) })),
              ]}
            />
            <View class="ms-auto min-w-0 flex-row items-center gap-1.5">
              {stats && entry?.fetchedAt ? (
                <Text testID={id("updated")} class={cx("truncate whitespace-nowrap text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>
                  {t(entry.error ? "usageStats.refresh.failed" : "usageStats.refresh.updated", { time: formatUpdated(entry.fetchedAt) })}
                </Text>
              ) : null}
              <View tooltip={<TooltipContent side="bottom" sideOffset={4}>{t("usageStats.refresh.action")}</TooltipContent>}>
                <Button
                  testID={id("refresh")}
                  variant="ghost"
                  size="icon"
                  class="h-7 w-7 text-muted-foreground"
                  onPress={refreshAll}
                  disabled={loading}
                  accessibilityLabel={t("usageStats.refresh.action")}
                >
                  <Icon name="refresh" class={cx("size-4", loading && "animate-spin motion-reduce:animate-none")} />
                </Button>
              </View>
            </View>
          </View>

          {stats ? (
            isEmptyReport(stats) ? (
              <>
                <View testID={id("empty")} class="flex-col items-center gap-1 py-16">
                  <Text class={cx("text-center font-semibold text-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]")}>{t("usageStats.empty.title")}</Text>
                  <Text class={cx("text-center text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{t("usageStats.empty.description")}</Text>
                </View>
                {history}
              </>
            ) : (
              <>
                <View testID={id("tiles")} class={cx("grid grid-cols-2 gap-2", today ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
                  <StatTile
                    testID={id("tile-sessions")}
                    label={t("usageStats.metric.sessions")}
                    value={formats.integer.format(stats.sessions)}
                    hint={t("usageStats.metric.subagents", { count: formats.integer.format(stats.subagents) })}
                  />
                  <StatTile testID={id("tile-prompts")} label={t("usageStats.metric.prompts")} value={formats.integer.format(stats.prompts)} />
                  <StatTile
                    testID={id("tile-tokens")}
                    label={t("usageStats.metric.tokens")}
                    value={formats.compact.format(stats.tokens.total)}
                    hint={t("usageStats.metric.tokensBreakdown", {
                      input: formats.compact.format(stats.tokens.input),
                      output: formats.compact.format(stats.tokens.output + stats.tokens.reasoning),
                      cache: formats.compact.format(cache),
                    })}
                  />
                  <StatTile testID={id("tile-cost")} label={t("usageStats.metric.cost")} value={formats.cost.format(stats.cost)} />
                  {today ? null : (
                    <>
                      <StatTile testID={id("tile-active-days")} label={t("usageStats.metric.activeDays")} value={formats.integer.format(stats.activeDays)} />
                      <StatTile testID={id("tile-streak")} label={t("usageStats.metric.streak")} value={formats.integer.format(stats.streak)} />
                    </>
                  )}
                </View>
                {today ? null : (
                  <ActivityChart
                    testID={id("activity")}
                    stats={stats}
                    timeZone={entry?.timeZone ?? "UTC"}
                    formats={formats}
                    projectDirectory={projectDirectory}
                    useLiveActivityTokens={props.useLiveActivityTokens}
                  />
                )}
                {history}
                <TokenComposition testID={id("composition")} stats={stats} formats={formats} />
                <EfficiencyTiles testID={id("efficiency")} stats={stats} formats={formats} />
                <ModelUsage testID={id("models")} models={stats.models} formats={formats} />
                <ToolsSection testID={id("tools")} state={tools} formats={formats} />
              </>
            )
          ) : loading ? (
            <>
              <View testID={id("loading")} accessibilityLiveRegion="polite" class="flex-row items-center justify-center gap-2 py-16 text-muted-foreground">
                <LiveAnnouncement message={t("usageStats.loading")} />
                <Icon name="loader-4" class="size-4 animate-spin motion-reduce:animate-none" />
                <Text class={cx(phoneSurface() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]")}>{t("usageStats.loading")}</Text>
              </View>
              {history}
            </>
          ) : (
            <>
              <View testID={id("error")} role="alert" class="flex-col items-center gap-3 py-16">
                <LiveAnnouncement message={announcementText(t("usageStats.error.title"), entry?.error)} />
                <Text class={cx("text-center font-semibold text-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]")}>{t("usageStats.error.title")}</Text>
                <Text class={cx("max-w-md text-center text-muted-foreground", phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{entry?.error ?? ""}</Text>
                <Button testID={id("retry")} variant="outline" size="sm" onPress={refreshAll} label={t("usageStats.error.retry")} />
              </View>
              {history}
            </>
          )}
        </View>
      </ScrollableOverlay>
    );
  };
}

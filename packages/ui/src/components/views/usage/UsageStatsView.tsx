import React from 'react';
import { Popover } from '@base-ui/react/popover';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-time';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { SettingsChipGroup } from '@/components/sections/shared/SettingsSection';
import { settingsChipClassName } from '@/components/sections/shared/settingsChip.styles';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getIntlLocale, useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import type { UsageModel, UsageStats } from '@/lib/opencode/session-stats';
import { formatDateTimeForPreference, formatTimeForPreference } from '@/lib/timeFormat';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useProjectsInSidebarOrder } from '@/components/session/sidebar/list/useProjectsInSidebarOrder';
import { useUIStore, type TimeFormatPreference } from '@/stores/useUIStore';

import {
  USAGE_RANGES,
  averagePer,
  buildActivitySeries,
  cacheHitRate,
  costPerMillionTokens,
  isEmptyReport,
  isPresetRange,
  isValidCustomRange,
  isSameLocalDay,
  localDateKey,
  projectDisplayName,
  reasoningShare,
  tokenSegments,
  toolSuccessRate,
  type ActivityBar,
  type TokenSegmentKey,
  type UsageCustomRange,
  type UsagePresetRange,
  type UsageRange,
} from './usageStatsModel';
import {
  selectUsageStatsEntry,
  selectUsageToolsEntry,
  useTodayRollover,
  useUsageRangeStore,
  useUsageStatsStore,
  type UsageToolsEntry,
} from './usageStatsStore';

const ALL_PROJECTS = '__all__';

const CUSTOM_RANGE = 'custom';

const TOKEN_SEGMENT_CLASSES = {
  input: 'bg-chart-1',
  output: 'bg-chart-2',
  cacheRead: 'bg-chart-3',
  cacheWrite: 'bg-chart-4',
} as const satisfies Record<TokenSegmentKey, string>;

const TOKEN_SEGMENT_LABEL_KEYS = {
  input: 'usageStats.tokens.input',
  output: 'usageStats.tokens.output',
  cacheRead: 'usageStats.tokens.cacheRead',
  cacheWrite: 'usageStats.tokens.cacheWrite',
} as const satisfies Record<TokenSegmentKey, I18nKey>;

const RANGE_LABEL_KEYS = {
  '1d': 'usageStats.range.1d',
  '7d': 'usageStats.range.7d',
  '30d': 'usageStats.range.30d',
  '90d': 'usageStats.range.90d',
  all: 'usageStats.range.all',
} as const satisfies Record<UsagePresetRange, I18nKey>;

function useUsageStats(range: UsageRange, projectDirectory: string | null) {
  const request = React.useMemo(() => ({ range, projectDirectory }), [range, projectDirectory]);
  const entry = useUsageStatsStore((store) => selectUsageStatsEntry(store, request));
  const load = useUsageStatsStore((store) => store.load);

  React.useLayoutEffect(() => {
    void load(request);
  }, [load, request, entry]);

  const reload = React.useCallback(() => void load(request), [load, request]);
  useTodayRollover(range === '1d', reload);

  const refresh = React.useCallback(() => void load(request, { force: true }), [load, request]);

  const toolsEntry = useUsageStatsStore((store) => selectUsageToolsEntry(store, request));
  const toolsRequested = useUsageStatsStore((store) => store.toolsRequested);
  const loadTools = useUsageStatsStore((store) => store.loadTools);
  const hasReport = Boolean(entry?.stats);
  React.useEffect(() => {
    if (toolsRequested && hasReport) void loadTools(request);
  }, [hasReport, loadTools, request, toolsRequested]);
  const requestTools = React.useCallback(() => void loadTools(request, { force: true }), [loadTools, request]);

  return { entry, refresh, tools: { entry: toolsEntry, load: requestTools } };
}

export function UsageStatsView({ className }: { className?: string }): React.ReactNode {
  const { t, locale } = useI18n();
  const intlLocale = getIntlLocale(locale);
  const projects = useProjectsInSidebarOrder(useProjectsStore((store) => store.projects));
  const range = useUsageRangeStore((store) => store.range);
  const lastCustom = useUsageRangeStore((store) => store.lastCustom);
  const choosePreset = useUsageRangeStore((store) => store.choosePreset);
  const applyCustom = useUsageRangeStore((store) => store.applyCustom);
  const [projectChoice, setProjectChoice] = React.useState<string>(ALL_PROJECTS);
  const selectedProject = projects.find((project) => project.id === projectChoice) ?? null;
  const { entry, refresh, tools } = useUsageStats(range, selectedProject?.path ?? null);
  const timeFormatPreference = useUIStore((store) => store.timeFormatPreference);
  const stats = entry?.stats ?? null;
  const loading = entry?.loading ?? true;

  const formats = React.useMemo(() => {
    return {
      integer: new Intl.NumberFormat(intlLocale),
      compact: new Intl.NumberFormat(intlLocale, { notation: 'compact', maximumFractionDigits: 1 }),
      decimal: new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 }),
      percent: new Intl.NumberFormat(intlLocale, { style: 'percent', maximumFractionDigits: 1 }),
      cost: new Intl.NumberFormat(intlLocale, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }),
      day: new Intl.DateTimeFormat(intlLocale, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
      milliseconds: new Intl.NumberFormat(intlLocale, { style: 'unit', unit: 'millisecond', unitDisplay: 'short', maximumFractionDigits: 0 }),
      seconds: new Intl.NumberFormat(intlLocale, { style: 'unit', unit: 'second', unitDisplay: 'short', maximumFractionDigits: 1 }),
      wholeSeconds: new Intl.NumberFormat(intlLocale, { style: 'unit', unit: 'second', unitDisplay: 'short', maximumFractionDigits: 0 }),
      minutes: new Intl.NumberFormat(intlLocale, { style: 'unit', unit: 'minute', unitDisplay: 'short', maximumFractionDigits: 0 }),
    };
  }, [intlLocale]);

  return (
    <ScrollableOverlay outerClassName={cn('h-full', className)} disableHorizontal>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <SettingsChipGroup
            value={isPresetRange(range) ? range : CUSTOM_RANGE}
            onChange={(next) => {
              if (next !== CUSTOM_RANGE) choosePreset(next);
            }}
            aria-label={t('usageStats.range.label')}
            options={USAGE_RANGES.map((option) => ({ value: option, label: t(RANGE_LABEL_KEYS[option]) }))}
          >
            <CustomRangeChip
              range={isPresetRange(range) ? lastCustom : range}
              selected={!isPresetRange(range)}
              dayFormat={formats.day}
              onApply={applyCustom}
            />
          </SettingsChipGroup>
          <Select value={selectedProject ? selectedProject.id : ALL_PROJECTS} onValueChange={setProjectChoice}>
            <SelectTrigger className="w-fit min-w-[140px] max-w-64" aria-label={t('usageStats.scope.label')}>
              <SelectValue>
                {() => (selectedProject ? projectDisplayName(selectedProject) : t('usageStats.scope.all'))}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value={ALL_PROJECTS}>{t('usageStats.scope.all')}</SelectItem>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  <span className="truncate" title={project.path}>{projectDisplayName(project)}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="ms-auto flex min-w-0 items-center gap-1.5">
            {stats && entry?.fetchedAt ? (
              <span
                className="truncate typography-micro text-muted-foreground"
                title={entry.error ?? undefined}
                role={entry.error ? 'status' : undefined}
              >
                {t(entry.error ? 'usageStats.refresh.failed' : 'usageStats.refresh.updated', {
                  time: formatUpdatedAt(entry.fetchedAt, timeFormatPreference),
                })}
              </span>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground"
                  onClick={refresh}
                  disabled={loading}
                  aria-label={t('usageStats.refresh.action')}
                >
                  <Icon name="refresh" className={cn('size-4', loading && 'animate-spin')} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={4}>{t('usageStats.refresh.action')}</TooltipContent>
            </Tooltip>
          </div>
        </div>

        {stats ? (
          isEmptyReport(stats) ? (
            <div className="flex flex-col items-center gap-1 py-16 text-center">
              <p className="typography-ui-label font-semibold text-foreground">{t('usageStats.empty.title')}</p>
              <p className="typography-micro text-muted-foreground">{t('usageStats.empty.description')}</p>
            </div>
          ) : (
            <UsageReport stats={stats} range={range} formats={formats} tools={tools} />
          )
        ) : loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground" role="status">
            <Icon name="loader-4" className="size-4 animate-spin" />
            <span className="typography-ui-label">{t('usageStats.loading')}</span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-16 text-center" role="alert">
            <p className="typography-ui-label font-semibold text-foreground">{t('usageStats.error.title')}</p>
            <p className="max-w-md break-words typography-micro text-muted-foreground">{entry?.error}</p>
            <Button type="button" variant="outline" size="sm" onClick={refresh}>
              {t('usageStats.error.retry')}
            </Button>
          </div>
        )}
      </div>
    </ScrollableOverlay>
  );
}

function CustomRangeChip({ range, selected, dayFormat, onApply }: {
  range: UsageCustomRange | null;
  selected: boolean;
  dayFormat: Intl.DateTimeFormat;
  onApply: (range: UsageCustomRange) => void;
}): React.ReactNode {
  const { t } = useI18n();
  const fieldId = React.useId();
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<UsageCustomRange>({ start: '', end: '' });
  const label = selected && range
    ? dayFormat.formatRange(parseDay(range.start), parseDay(range.end))
    : t('usageStats.range.custom');
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          const today = localDateKey(new Date());
          setDraft(range ?? { start: today, end: today });
        }
        setOpen(next);
      }}
    >
      <Popover.Trigger
        render={<Button type="button" variant="ghost" size="sm" aria-pressed={selected} className={settingsChipClassName(selected)} />}
      >
        <span dir="auto">{label}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={8} className="z-50">
          <Popover.Popup
            aria-label={t('usageStats.range.custom')}
            className={cn(dropdownMenuPopupClass, 'flex w-fit max-w-[calc(100vw-2rem)] flex-col gap-3 p-3')}
          >
            <div className="flex flex-wrap gap-3">
              <div className="flex flex-col gap-1">
                <span id={`${fieldId}-start-label`} className="typography-micro text-muted-foreground">{t('usageStats.range.customStart')}</span>
                <DatePicker
                  value={draft.start}
                  onChange={(start) => setDraft((previous) => ({ ...previous, start }))}
                  placeholder={t('usageStats.range.customPick')}
                  id={`${fieldId}-start`}
                  ariaLabelledBy={`${fieldId}-start-label ${fieldId}-start`}
                />
              </div>
              <div className="flex flex-col gap-1">
                <span id={`${fieldId}-end-label`} className="typography-micro text-muted-foreground">{t('usageStats.range.customEnd')}</span>
                <DatePicker
                  value={draft.end}
                  onChange={(end) => setDraft((previous) => ({ ...previous, end }))}
                  placeholder={t('usageStats.range.customPick')}
                  id={`${fieldId}-end`}
                  ariaLabelledBy={`${fieldId}-end-label ${fieldId}-end`}
                />
              </div>
            </div>
            <div className="flex min-h-8 items-center gap-3">
              <p className="w-0 min-w-0 flex-1 typography-micro text-muted-foreground" role="status">
                {draft.end < draft.start ? t('usageStats.range.customEndBeforeStart') : null}
              </p>
              <Button
                type="button"
                size="sm"
                className="shrink-0"
                disabled={!isValidCustomRange(draft)}
                onClick={() => {
                  onApply(draft);
                  setOpen(false);
                }}
              >
                {t('usageStats.range.customApply')}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function formatUpdatedAt(timestamp: number, preference: TimeFormatPreference): string {
  if (isSameLocalDay(timestamp, Date.now())) return formatTimeForPreference(timestamp, preference);
  return formatDateTimeForPreference(timestamp, preference, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

type Formats = {
  integer: Intl.NumberFormat;
  compact: Intl.NumberFormat;
  decimal: Intl.NumberFormat;
  percent: Intl.NumberFormat;
  cost: Intl.NumberFormat;
  day: Intl.DateTimeFormat;
  milliseconds: Intl.NumberFormat;
  seconds: Intl.NumberFormat;
  wholeSeconds: Intl.NumberFormat;
  minutes: Intl.NumberFormat;
};

type ToolsState = { entry: UsageToolsEntry | undefined; load: () => void };

function UsageReport({ stats, range, formats, tools }: { stats: UsageStats; range: UsageRange; formats: Formats; tools: ToolsState }): React.ReactNode {
  const { t } = useI18n();
  const cache = stats.tokens.cacheRead + stats.tokens.cacheWrite;
  const today = range === '1d';
  return (
    <>
      <div className={cn('grid grid-cols-2 gap-2', today ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>
        <StatTile
          label={t('usageStats.metric.sessions')}
          value={formats.integer.format(stats.sessions)}
          hint={t('usageStats.metric.subagents', { count: formats.integer.format(stats.subagents) })}
        />
        <StatTile label={t('usageStats.metric.prompts')} value={formats.integer.format(stats.prompts)} />
        <StatTile
          label={t('usageStats.metric.tokens')}
          value={formats.compact.format(stats.tokens.total)}
          hint={t('usageStats.metric.tokensBreakdown', {
            input: formats.compact.format(stats.tokens.input),
            output: formats.compact.format(stats.tokens.output + stats.tokens.reasoning),
            cache: formats.compact.format(cache),
          })}
        />
        <StatTile label={t('usageStats.metric.cost')} value={formats.cost.format(stats.cost)} />
        {today ? null : (
          <>
            <StatTile label={t('usageStats.metric.activeDays')} value={formats.integer.format(stats.activeDays)} />
            <StatTile label={t('usageStats.metric.streak')} value={formats.integer.format(stats.streak)} />
          </>
        )}
      </div>

      {today ? null : <ActivityChart stats={stats} formats={formats} />}

      <TokenComposition stats={stats} formats={formats} />

      <EfficiencyTiles stats={stats} formats={formats} />

      <ModelUsage models={stats.models} formats={formats} />

      <ToolsSection state={tools} formats={formats} />
    </>
  );
}

function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }): React.ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-edge bg-[var(--surface-elevated)] px-3 py-2.5">
      <span className="truncate typography-micro text-muted-foreground">{label}</span>
      <span className="truncate text-xl font-semibold tabular-nums text-foreground">{value}</span>
      {hint ? <span className="truncate typography-micro text-muted-foreground" title={hint}>{hint}</span> : null}
    </div>
  );
}

function Section({
  title,
  caption,
  actions,
  children,
}: {
  title: string;
  caption?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h2 className="typography-ui-label font-semibold text-foreground">{title}</h2>
        {actions ?? (caption ? <span className="truncate typography-micro text-muted-foreground">{caption}</span> : null)}
      </div>
      {children}
    </section>
  );
}

const parseDay = (key: string): Date => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};

function ActivityChart({ stats, formats }: { stats: UsageStats; formats: Formats }): React.ReactNode {
  const { t } = useI18n();
  const series = React.useMemo(() => buildActivitySeries(stats), [stats]);
  const [active, setActive] = React.useState<number | null>(null);
  const weekly = series.unit === 'week';
  const title = t(weekly ? 'usageStats.activity.titleWeekly' : 'usageStats.activity.titleDaily');
  const labelFor = (bar: ActivityBar) =>
    bar.start === bar.end
      ? formats.day.format(parseDay(bar.start))
      : `${formats.day.format(parseDay(bar.start))} – ${formats.day.format(parseDay(bar.end))}`;
  const describe = (bar: ActivityBar) => t('usageStats.activity.barLabel', { date: labelFor(bar), count: formats.integer.format(bar.steps) });
  const count = series.bars.length;
  const activeBar = active !== null && active < count ? series.bars[active] : null;
  const first = series.bars[0];
  const last = series.bars[count - 1];

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const current = active ?? count - 1;
    const next = event.key === 'ArrowLeft' ? Math.max(0, current - 1)
      : event.key === 'ArrowRight' ? Math.min(count - 1, current + 1)
        : event.key === 'Home' ? 0
          : event.key === 'End' ? count - 1
            : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  };

  return (
    <Section title={title} caption={t(weekly ? 'usageStats.activity.captionWeekly' : 'usageStats.activity.captionDaily')}>
      <div dir="ltr" className="rounded-lg border border-edge bg-[var(--surface-elevated)] px-3 pb-2 pt-3">
        <div
          className="relative flex h-32 items-end gap-px rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]"
          role="group"
          tabIndex={0}
          aria-label={title}
          onKeyDown={handleKeyDown}
          onFocus={() => setActive((value) => value ?? (count > 0 ? count - 1 : null))}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
        >
          {series.bars.map((bar, index) => {
            const height = series.max > 0 ? Math.max(bar.steps > 0 ? 4 : 0, (bar.steps / series.max) * 100) : 0;
            const dimmed = activeBar !== null && index !== active;
            return (
              <div key={bar.start} className="flex h-full min-w-0 flex-1 items-end" onPointerEnter={() => setActive(index)}>
                <div
                  className={cn(
                    'w-full rounded-t-[2px] transition-opacity duration-100',
                    bar.steps > 0 ? 'bg-chart-1' : 'bg-edge',
                    dimmed && 'opacity-40',
                  )}
                  style={{ height: bar.steps > 0 ? `${height}%` : '1px' }}
                />
              </div>
            );
          })}
          {activeBar && active !== null ? (
            <div
              className="oc-glass-tooltip pointer-events-none absolute bottom-full z-10 mb-1.5 w-max max-w-56 rounded-xl border border-edge px-3 py-1.5 typography-meta text-[var(--surface-elevated-foreground)]"
              style={{
                left: `${((active + 0.5) / count) * 100}%`,
                transform: `translateX(${active < count / 3 ? '-15%' : active > (count * 2) / 3 ? '-85%' : '-50%'})`,
              }}
              aria-live="polite"
            >
              {describe(activeBar)}
            </div>
          ) : null}
        </div>
        {first && last ? (
          <div className="mt-1.5 flex justify-between gap-2 typography-micro text-muted-foreground">
            <span>{formats.day.format(parseDay(first.start))}</span>
            <span>{formats.day.format(parseDay(last.end))}</span>
          </div>
        ) : null}
      </div>
    </Section>
  );
}

function TokenComposition({ stats, formats }: { stats: UsageStats; formats: Formats }): React.ReactNode {
  const { t } = useI18n();
  const segments = tokenSegments(stats.tokens);
  if (stats.tokens.total <= 0) return null;
  return (
    <Section title={t('usageStats.tokens.title')}>
      <div className="flex flex-col gap-2.5 rounded-lg border border-edge bg-[var(--surface-elevated)] px-3 py-3">
        <div className="flex h-2.5 w-full overflow-hidden rounded-full" aria-hidden="true">
          {segments
            .filter((segment) => segment.value > 0)
            .map((segment) => (
              <div
                key={segment.key}
                className={cn('h-full', TOKEN_SEGMENT_CLASSES[segment.key])}
                style={{ width: `${(segment.value / stats.tokens.total) * 100}%` }}
              />
            ))}
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
          {segments.map((segment) => (
            <div key={segment.key} className="flex min-w-0 items-center gap-1.5">
              <span className={cn('size-2 shrink-0 rounded-full', TOKEN_SEGMENT_CLASSES[segment.key])} aria-hidden="true" />
              <span className="min-w-0 truncate typography-micro text-muted-foreground">{t(TOKEN_SEGMENT_LABEL_KEYS[segment.key])}</span>
              <span className="ms-auto shrink-0 typography-micro tabular-nums text-foreground">
                {t('usageStats.tokens.legendValue', {
                  value: formats.compact.format(segment.value),
                  share: formats.percent.format(segment.value / stats.tokens.total),
                })}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}

function EfficiencyTiles({ stats, formats }: { stats: UsageStats; formats: Formats }): React.ReactNode {
  const { t } = useI18n();
  const hitRate = cacheHitRate(stats.tokens);
  const costPerSession = averagePer(stats.cost, stats.sessions);
  const perMillion = costPerMillionTokens(stats.cost, stats.tokens.total);
  const tokensPerSession = averagePer(stats.tokens.total, stats.sessions);
  const stepsPerSession = averagePer(stats.steps, stats.sessions);
  const reasoning = reasoningShare(stats.tokens);
  return (
    <Section title={t('usageStats.efficiency.title')}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <StatTile label={t('usageStats.efficiency.cacheHitRate')} value={hitRate === null ? '—' : formats.percent.format(hitRate)} />
        <StatTile
          label={t('usageStats.efficiency.costPerSession')}
          value={costPerSession === null ? '—' : formats.cost.format(costPerSession)}
        />
        <StatTile
          label={t('usageStats.efficiency.costPerMillion')}
          value={perMillion === null ? '—' : formats.cost.format(perMillion)}
        />
        <StatTile
          label={t('usageStats.efficiency.tokensPerSession')}
          value={tokensPerSession === null ? '—' : formats.compact.format(tokensPerSession)}
        />
        <StatTile
          label={t('usageStats.efficiency.stepsPerSession')}
          value={stepsPerSession === null ? '—' : formats.decimal.format(stepsPerSession)}
        />
        <StatTile label={t('usageStats.efficiency.reasoningShare')} value={reasoning === null ? '—' : formats.percent.format(reasoning)} />
      </div>
    </Section>
  );
}

function formatDuration(ms: number, formats: Formats): string {
  if (ms < 1000) return formats.milliseconds.format(Math.round(ms));
  const seconds = ms / 1000;
  if (seconds < 60) return formats.seconds.format(seconds);
  return `${formats.minutes.format(Math.floor(seconds / 60))} ${formats.wholeSeconds.format(Math.round(seconds % 60))}`;
}

function ToolsSection({ state, formats }: { state: ToolsState; formats: Formats }): React.ReactNode {
  const { t } = useI18n();
  const tools = state.entry?.tools ?? null;
  if (!tools || tools.mode === 'none') {
    const loading = state.entry?.loading ?? false;
    const error = state.entry?.error ?? null;
    return (
      <Section title={t('usageStats.tools.title')} caption={t('usageStats.tools.caption')}>
        {error && !loading ? (
          <div className="flex flex-col items-start gap-2" role="alert">
            <p className="typography-micro text-foreground">{t('usageStats.tools.loadFailed')}</p>
            <p dir="auto" className="max-w-md break-words typography-micro text-muted-foreground">{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={state.load}>
              {t('usageStats.error.retry')}
            </Button>
          </div>
        ) : (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={state.load} disabled={loading} aria-busy={loading}>
              {loading ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
              {t('usageStats.tools.load')}
            </Button>
          </div>
        )}
      </Section>
    );
  }
  const successRate = toolSuccessRate(tools.totals);
  const rows = tools.mode === 'detail' ? tools.usage.filter((tool) => tool.calls > 0).slice(0, 8) : [];
  return (
    <Section title={t('usageStats.tools.title')}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label={t('usageStats.tools.calls')} value={formats.integer.format(tools.totals.calls)} />
        <StatTile label={t('usageStats.tools.successRate')} value={successRate === null ? '—' : formats.percent.format(successRate)} />
        <StatTile label={t('usageStats.tools.failed')} value={formats.integer.format(tools.totals.failed)} />
        <StatTile label={t('usageStats.tools.unfinished')} value={formats.integer.format(tools.totals.unfinished)} />
      </div>
      {rows.length > 0 ? (
        <ul className="flex flex-col gap-2.5 rounded-lg border border-edge bg-[var(--surface-elevated)] px-3 py-3">
          {rows.map((tool) => (
            <li key={tool.name} className="flex min-w-0 flex-col gap-1">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate font-mono typography-micro text-foreground" title={tool.name}>
                  {tool.name}
                </span>
                <span className="shrink-0 typography-micro tabular-nums text-muted-foreground">
                  {tool.durationP50 !== null
                    ? t('usageStats.tools.rowStats', {
                        count: formats.integer.format(tool.calls),
                        duration: formatDuration(tool.durationP50, formats),
                      })
                    : t('usageStats.tools.rowStatsNoDuration', { count: formats.integer.format(tool.calls) })}
                </span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-edge" aria-hidden="true">
                {tool.succeeded > 0 ? (
                  <div className="h-full bg-status-success" style={{ width: `${(tool.succeeded / tool.calls) * 100}%` }} />
                ) : null}
                {tool.failed > 0 ? (
                  <div className="h-full bg-status-error" style={{ width: `${(tool.failed / tool.calls) * 100}%` }} />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

type ModelDimension = 'tokens' | 'cost' | 'steps';

const MODEL_DIMENSIONS: readonly ModelDimension[] = ['tokens', 'cost', 'steps'];

const MODEL_DIMENSION_LABEL_KEYS = {
  tokens: 'usageStats.models.byTokens',
  cost: 'usageStats.models.byCost',
  steps: 'usageStats.models.bySteps',
} as const satisfies Record<ModelDimension, I18nKey>;

function ModelUsage({ models, formats }: { models: UsageModel[]; formats: Formats }): React.ReactNode {
  const { t } = useI18n();
  const providers = useConfigStore((state) => state.providers);
  const [dimension, setDimension] = React.useState<ModelDimension>('tokens');
  const valueOf = React.useCallback(
    (model: UsageModel): number =>
      (dimension === 'tokens' ? model.tokens.total : dimension === 'cost' ? model.cost : model.steps),
    [dimension],
  );
  const ranked = React.useMemo(() => [...models].sort((a, b) => valueOf(b) - valueOf(a)), [models, valueOf]);
  const max = ranked.reduce((peak, model) => Math.max(peak, valueOf(model)), 0);

  return (
    <Section
      title={t('usageStats.models.title')}
      actions={
        models.length > 0 ? (
          <SettingsChipGroup
            value={dimension}
            onChange={setDimension}
            aria-label={t('usageStats.models.compareBy')}
            options={MODEL_DIMENSIONS.map((option) => ({ value: option, label: t(MODEL_DIMENSION_LABEL_KEYS[option]) }))}
          />
        ) : undefined
      }
    >
      {models.length === 0 ? (
        <p className="typography-micro text-muted-foreground">{t('usageStats.models.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {ranked.map((model) => {
            const provider = providers.find((entry) => entry.id === model.providerID);
            const providerName = provider?.name || model.providerID;
            const name = getProviderModelDisplayName(provider, model.modelID) || model.modelID;
            const share = max > 0 ? (valueOf(model) / max) * 100 : 0;
            return (
              <li key={`${model.providerID}/${model.modelID}#${model.variant ?? ''}`} className="flex min-w-0 flex-col gap-1">
                <div className="flex min-w-0 items-center gap-2">
                  <ProviderLogo providerId={model.providerID} alt={providerName} className="size-4 shrink-0" />
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5 truncate" title={`${providerName} · ${model.providerID}/${model.modelID}`}>
                    <span className="truncate typography-ui-label text-foreground">{name}</span>
                    {model.variant ? <span className="shrink-0 typography-micro text-muted-foreground">{model.variant}</span> : null}
                    <span className="hidden shrink-0 typography-micro text-muted-foreground sm:inline">{providerName}</span>
                  </span>
                  <span className="shrink-0 typography-micro tabular-nums text-muted-foreground">
                    {dimension === 'steps'
                      ? `${formats.integer.format(model.steps)} · ${formats.cost.format(model.cost)}`
                      : `${formats.compact.format(model.tokens.total)} · ${formats.cost.format(model.cost)}`}
                  </span>
                </div>
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-edge" aria-hidden="true">
                  {dimension === 'tokens' ? (
                    <div className="flex h-full" style={{ width: `${share}%` }}>
                      {tokenSegments(model.tokens)
                        .filter((segment) => segment.value > 0)
                        .map((segment) => (
                          <div
                            key={segment.key}
                            className={cn('h-full', TOKEN_SEGMENT_CLASSES[segment.key])}
                            style={{ width: `${(segment.value / model.tokens.total) * 100}%` }}
                          />
                        ))}
                    </div>
                  ) : share > 0 ? (
                    <div className="h-full bg-chart-1" style={{ width: `${share}%` }} />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { SettingsChipGroup } from '@/components/sections/shared/SettingsSection';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { formatDateTimeForPreference, formatTimeForPreference } from '@/lib/timeFormat';
import { cn } from '@/lib/utils';
import { useOpenCodeProjectID } from '@/hooks/useOpenCodeProjectID';
import { resolveModelMetadata } from '@/stores/config/metadata';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';

import { parseDay, type Formats } from './usageStatsFormat';
import { Section } from './UsageStatsSection';
import { activityAxisScale, isSameLocalDay, projectDisplayName, type UsageRange } from './usageStatsModel';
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
  type HistoryBar,
  type HistoryDimension,
  type HistoryGroup,
  type HistoryMetric,
} from './usageHistoryModel';
import { useUsageHistoryStore, type UsageHistory } from './usageHistoryStore';

const GLOBAL_PROJECT_KEY = 'global';
const CHATS_PROJECT_KEY = 'chats';

const DIMENSIONS: readonly HistoryDimension[] = ['provider', 'model', 'project'];

const DIMENSION_LABEL_KEYS = {
  provider: 'usageStats.history.byProvider',
  model: 'usageStats.history.byModel',
  project: 'usageStats.history.byProject',
} as const satisfies Record<HistoryDimension, I18nKey>;

const CAPTION_KEYS = {
  day: { spend: 'usageStats.history.captionDailyCost', tokens: 'usageStats.history.captionDailyTokens' },
  week: { spend: 'usageStats.history.captionWeeklyCost', tokens: 'usageStats.history.captionWeeklyTokens' },
} as const satisfies Record<'day' | 'week', Record<HistoryMetric, I18nKey>>;

const SEGMENT_CLASSES = ['bg-chart-1', 'bg-chart-2', 'bg-chart-3', 'bg-chart-4', 'bg-chart-5'] as const;
const OTHER_SEGMENT_CLASS = 'bg-muted-foreground';

export type HistoryProjectLabel = { id: string; label: string };

function axisLabelTransform(tick: number, top: number): string {
  if (tick === top) return 'translateY(0)';
  if (tick === 0) return 'translateY(-100%)';
  return 'translateY(-50%)';
}

function usePriceLookup() {
  const modelsMetadata = useConfigStore((state) => state.modelsMetadata);
  const providers = useConfigStore((state) => state.providers);
  return React.useMemo(
    () => createPriceLookup(
      (providerID, modelID) => resolveModelMetadata(modelsMetadata, providers, providerID, modelID)?.cost,
      modelsMetadata,
    ),
    [modelsMetadata, providers],
  );
}

export function UsageHistorySection({
  range,
  project,
  projectLabels,
  formats,
}: {
  range: UsageRange;
  project: { id: string; path: string } | null;
  projectLabels: readonly HistoryProjectLabel[];
  formats: Formats;
}): React.ReactNode {
  const { t } = useI18n();
  const entry = useUsageHistoryStore((state) => state.entry);
  const providers = useConfigStore((state) => state.providers);
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const priceOf = usePriceLookup();
  const [chosenDimension, setDimension] = React.useState<HistoryDimension>('provider');
  const dimension = project !== null && chosenDimension === 'project' ? 'provider' : chosenDimension;
  const history = entry.history;
  const opencodeProjectID = useOpenCodeProjectID(project?.path ?? null);
  const projectKey = project === null
    ? null
    : history?.projects.find((known) => opencodeProjectID !== null && known.opencodeProjectIDs.includes(opencodeProjectID))?.key ?? project.id;

  const view = React.useMemo(() => {
    if (!history) return null;
    const days = historyDayRange(range, history.days[0]?.date ?? null, new Date());
    if (!days) return null;
    const selected = selectHistoryDays(history, days, projectKey);
    const groups = groupHistory(selected, dimension, priceOf);
    const totals = historyTotals(selected, priceOf);
    const metric: HistoryMetric = totals.cost + totals.estimate > 0 ? 'spend' : 'tokens';
    const chartKeys = chartGroupKeys(groups);
    const series = buildHistorySeries(selected, days, dimension, chartKeys, metric, priceOf);
    return { groups, totals, metric, chartKeys, series, empty: selected.length === 0 };
  }, [dimension, history, priceOf, projectKey, range]);

  const groupLabel = (group: { key: string; providerID: string | null; modelID: string | null; projectKey: string | null }) => {
    if (group.key === OTHER_GROUP) return t('usageStats.history.other');
    if (group.key === UNATTRIBUTED_GROUP) return t('usageStats.history.unattributed');
    if (group.projectKey === CHATS_PROJECT_KEY) return t('usageStats.history.chats');
    if (group.projectKey !== null) return projectLabel(group.projectKey, history, projectLabels, t('usageStats.history.noProject'));
    const provider = providers.find((entry) => entry.id === group.providerID);
    if (group.modelID !== null) return getProviderModelDisplayName(provider, group.modelID) || group.modelID;
    return provider?.name || group.providerID || '';
  };

  const money = (value: { cost: number; estimate: number }) => {
    if (value.cost > 0 && value.estimate > 0) {
      return t('usageStats.history.costAndEstimate', { cost: formats.cost.format(value.cost), estimate: formats.cost.format(value.estimate) });
    }
    if (value.estimate > 0) return t('usageStats.history.estimate', { estimate: formats.cost.format(value.estimate) });
    return formats.cost.format(value.cost);
  };

  const dimensionOptions = DIMENSIONS
    .filter((option) => option !== 'project' || project === null)
    .map((option) => ({ value: option, label: t(DIMENSION_LABEL_KEYS[option]) }));

  return (
    <Section
      title={t('usageStats.history.title')}
      subtitle={view && !view.empty ? t(CAPTION_KEYS[view.series.unit][view.metric]) : undefined}
      actions={
        <SettingsChipGroup
          value={dimension}
          onChange={setDimension}
          aria-label={t('usageStats.history.groupBy')}
          options={dimensionOptions}
        />
      }
    >
      {view && !view.empty ? (
        <>
          <div className="flex flex-col gap-3 oc-tile rounded-xl px-3 pb-2 pt-3">
            <HistoryTotalsRow totals={view.totals} formats={formats} />
            <HistoryChart
              bars={view.series.bars}
              metric={view.metric}
              chartKeys={view.chartKeys}
              formats={formats}
              labelOf={(key) => {
                const group = view.groups.find((entry) => entry.key === key);
                return group ? groupLabel(group) : t('usageStats.history.other');
              }}
              title={t('usageStats.history.title')}
            />
          </div>
          <HistoryGroupList
            groups={view.groups}
            chartKeys={view.chartKeys}
            formats={formats}
            labelOf={groupLabel}
            providerOf={(group) => (group.modelID !== null && group.providerID !== null
              ? providers.find((entry) => entry.id === group.providerID)?.name || group.providerID
              : null)}
            money={money}
          />
        </>
      ) : (
        <p className="py-6 text-center typography-micro text-muted-foreground">
          {entry.syncing && !history?.syncedAt ? t('usageStats.history.firstSync') : t('usageStats.history.empty')}
        </p>
      )}
      <div className="flex min-h-6 items-center gap-1.5 typography-micro text-muted-foreground">
        {entry.syncing ? (
          <span className="flex min-w-0 items-center gap-1.5" role="status">
            <Spinner className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('usageStats.history.syncing')}</span>
          </span>
        ) : entry.error ? (
          <span className="flex min-w-0 items-center gap-1.5 text-foreground" role="alert" title={entry.error}>
            <Icon name="error-warning" className="size-3.5 shrink-0 text-[var(--status-error)]" />
            <span className="truncate">{t('usageStats.history.syncFailed', { error: entry.error })}</span>
          </span>
        ) : history?.syncedAt ? (
          <span className="truncate">
            {t('usageStats.history.saved', {
              time: isSameLocalDay(history.syncedAt, Date.now())
                ? formatTimeForPreference(history.syncedAt, timeFormatPreference)
                : formatDateTimeForPreference(history.syncedAt, timeFormatPreference, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
            })}
          </span>
        ) : null}
      </div>
    </Section>
  );
}

function projectLabel(key: string, history: UsageHistory | null, labels: readonly HistoryProjectLabel[], noProject: string): string {
  if (key === GLOBAL_PROJECT_KEY) return noProject;
  const sidebar = labels.find((entry) => entry.id === key);
  if (sidebar) return sidebar.label;
  const known = history?.projects.find((entry) => entry.key === key);
  return known ? projectDisplayName({ label: known.name, path: known.path }) : key;
}

function HistoryTotalsRow({ totals, formats }: { totals: ReturnType<typeof historyTotals>; formats: Formats }): React.ReactNode {
  const { t } = useI18n();
  const items: { label: string; value: string }[] = [
    { label: t('usageStats.history.totalBilled'), value: formats.cost.format(totals.cost) },
  ];
  if (totals.estimate > 0) {
    items.push({ label: t('usageStats.history.totalEstimated'), value: t('usageStats.history.estimate', { estimate: formats.cost.format(totals.estimate) }) });
  }
  items.push(
    { label: t('usageStats.metric.tokens'), value: formats.compact.format(totals.tokens) },
    { label: t('usageStats.metric.prompts'), value: formats.integer.format(totals.prompts) },
  );
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1">
      {items.map((item) => (
        <div key={item.label} className="flex min-w-0 items-baseline gap-1.5">
          <dt className="typography-micro text-muted-foreground">{item.label}</dt>
          <dd className="typography-ui-label font-semibold tabular-nums text-foreground">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function HistoryChart({
  bars,
  metric,
  chartKeys,
  formats,
  labelOf,
  title,
}: {
  bars: HistoryBar[];
  metric: HistoryMetric;
  chartKeys: readonly string[];
  formats: Formats;
  labelOf: (key: string) => string;
  title: string;
}): React.ReactNode {
  const { t } = useI18n();
  const [active, setActive] = React.useState<number | null>(null);
  const max = Math.max(0, ...bars.map((bar) => bar.total));
  const scale = activityAxisScale(max, false);
  const count = bars.length;
  const activeBar = active !== null && active < count ? bars[active] : null;
  const format = (value: number) => (metric === 'spend' ? formats.cost.format(value) : formats.compact.format(value));
  const tick = (value: number) => (metric === 'spend' ? formats.costCompact.format(value) : formats.compact.format(value));
  const axisPercent = (value: number) => (scale.top > 0 ? (value / scale.top) * 100 : 0);
  const dateOf = (bar: HistoryBar) =>
    bar.start === bar.end
      ? formats.day.format(parseDay(bar.start))
      : `${formats.day.format(parseDay(bar.start))} – ${formats.day.format(parseDay(bar.end))}`;
  const segmentClass = (key: string) => {
    const index = chartKeys.indexOf(key);
    return index >= 0 ? SEGMENT_CLASSES[index] : OTHER_SEGMENT_CLASS;
  };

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
    <div dir="ltr">
      <div className="flex h-32 gap-2">
        <div className="relative w-12 shrink-0" aria-hidden="true">
          {scale.ticks.map((value) => (
            <span
              key={value}
              className="absolute end-0 typography-micro tabular-nums text-muted-foreground"
              style={{ top: `${100 - axisPercent(value)}%`, transform: axisLabelTransform(value, scale.top) }}
            >
              {tick(value)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            {scale.ticks.map((value) => (
              <div
                key={value}
                className={cn('absolute inset-x-0 border-t border-edge', value === 0 ? 'opacity-70' : 'opacity-40')}
                style={{ bottom: `${axisPercent(value)}%` }}
              />
            ))}
          </div>
          <div
            className="relative flex h-full items-end gap-px rounded-sm oc-control-focus outline-none"
            role="group"
            tabIndex={0}
            aria-label={title}
            onKeyDown={handleKeyDown}
            onFocus={() => setActive((value) => value ?? (count > 0 ? count - 1 : null))}
            onBlur={() => setActive(null)}
            onPointerLeave={() => setActive(null)}
          >
            {bars.map((bar, index) => {
              const dimmed = activeBar !== null && index !== active;
              const height = bar.total > 0 && scale.top > 0 ? Math.max(4, (bar.total / scale.top) * 100) : 0;
              return (
                <div key={bar.start} className="flex h-full min-w-0 flex-1 items-end" onPointerEnter={() => setActive(index)}>
                  {height > 0 ? (
                    <div
                      className={cn('flex w-full flex-col-reverse overflow-hidden rounded-t-[2px] transition-opacity duration-100', dimmed && 'opacity-40')}
                      style={{ height: `${height}%` }}
                    >
                      {bar.segments.filter((segment) => segment.value > 0).map((segment) => (
                        <div
                          key={segment.key}
                          className={cn('w-full shrink-0', segmentClass(segment.key))}
                          style={{ height: `${(segment.value / bar.total) * 100}%` }}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="h-px w-full bg-edge" />
                  )}
                </div>
              );
            })}
            {activeBar && active !== null ? (
              <div
                className="oc-glass-tooltip pointer-events-none absolute top-full z-10 mt-1.5 flex w-max max-w-64 flex-col gap-0.5 rounded-md px-[9px] py-[5px] typography-meta text-[var(--surface-elevated-foreground)]"
                style={{
                  left: `${((active + 0.5) / count) * 100}%`,
                  transform: `translateX(${active < count / 3 ? '-15%' : active > (count * 2) / 3 ? '-85%' : '-50%'})`,
                }}
                aria-live="polite"
              >
                <span>{t('usageStats.history.barLabel', { date: dateOf(activeBar), value: format(activeBar.total) })}</span>
                {activeBar.segments.filter((segment) => segment.value > 0).map((segment) => (
                  <span key={segment.key} className="flex min-w-0 items-center gap-1.5 typography-micro text-muted-foreground">
                    <span className={cn('size-2 shrink-0 rounded-full', segmentClass(segment.key))} aria-hidden="true" />
                    <span className="min-w-0 truncate">{labelOf(segment.key)}</span>
                    <span className="ms-auto shrink-0 ps-2 tabular-nums text-foreground">{format(segment.value)}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {count > 0 ? (
        <div className="mt-1.5 flex gap-2">
          <div className="w-12 shrink-0" aria-hidden="true" />
          <div className="flex flex-1 justify-between gap-2 typography-micro text-muted-foreground">
            <span>{formats.day.format(parseDay(bars[0].start))}</span>
            <span>{formats.day.format(parseDay(bars[count - 1].end))}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function HistoryGroupList({
  groups,
  chartKeys,
  formats,
  labelOf,
  providerOf,
  money,
}: {
  groups: HistoryGroup[];
  chartKeys: readonly string[];
  formats: Formats;
  labelOf: (group: HistoryGroup) => string;
  providerOf: (group: HistoryGroup) => string | null;
  money: (value: { cost: number; estimate: number }) => string;
}): React.ReactNode {
  const { t } = useI18n();
  return (
    <ul className="flex flex-col gap-2">
      {groups.map((group) => {
        const index = chartKeys.indexOf(group.key);
        const label = labelOf(group);
        const provider = providerOf(group);
        const hint = [
          group.estimate > 0 ? t('usageStats.history.estimateHint') : null,
          group.unpriced > 0 ? t('usageStats.history.unpricedHint', { tokens: formats.compact.format(group.unpriced) }) : null,
        ].filter(Boolean).join(' ');
        const value = (
          <span className="typography-micro tabular-nums text-muted-foreground">
            {t('usageStats.history.rowValue', { tokens: formats.compact.format(group.tokens), cost: money(group) })}
          </span>
        );
        return (
          <li key={group.key} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={cn('size-2 shrink-0 rounded-full', index >= 0 ? SEGMENT_CLASSES[index] : OTHER_SEGMENT_CLASS)} aria-hidden="true" />
            {group.providerID ? (
              <ProviderLogo providerId={group.providerID} alt="" className="size-4 shrink-0" />
            ) : (
              <Icon name={group.projectKey !== null ? 'folder' : 'contract-up-down'} className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="flex min-w-32 flex-1 items-baseline gap-1.5 truncate" title={provider ? `${label} · ${provider}` : label}>
              <span className="truncate typography-ui-label text-foreground">{label}</span>
              {provider ? <span className="hidden shrink-0 typography-micro text-muted-foreground sm:inline">{provider}</span> : null}
            </span>
            {hint ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="ms-auto flex cursor-default items-center gap-1" tabIndex={0}>
                    {value}
                    <Icon name="information" className="size-3.5 text-muted-foreground" />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-72">{hint}</TooltipContent>
              </Tooltip>
            ) : <span className="ms-auto flex items-center">{value}</span>}
          </li>
        );
      })}
    </ul>
  );
}

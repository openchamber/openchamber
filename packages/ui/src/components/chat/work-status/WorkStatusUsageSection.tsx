import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { QuotaProviderLogo } from '@/components/usage/QuotaProviderLogo';
import { preloadProviderLogos } from '@/hooks/useProviderLogo';
import { compactQuotaValueLabel, formatQuotaResetLabel, formatQuotaResetShort, formatQuotaWindowValueLabel, isExtensionQuotaProviderId } from '@/lib/quota';
import { useQuotaAutoRefresh, useQuotaDropdownProviderIds, useQuotaScope, useQuotaStore, type QuotaMachine } from '@/stores/useQuotaStore';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useUIStore } from '@/stores/useUIStore';
import { useUsageProviderGroups, type UsageProviderGroup } from '@/components/usage/usageGroups';
import { UsageGiftResetButton } from '@/components/usage/UsageGiftResetButton';
import { useLimitResetButton } from '@/components/usage/UsageLimitResetButton';
import { useLimitResets } from '@/hooks/useLimitResets';
import { useConfigStore } from '@/stores/useConfigStore';
import { pickUsageHeadline } from './usageHeadline';
import { WorkStatusRow, WorkStatusCollapsibleSection, WorkStatusValue } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';
import { WorkStatusTouchContext } from './touchContext';
import { usageValueTone } from './usageValueTone';
import type { UsageLimitReset } from '@/types';

const LIMIT_RESET_LABEL_KEY = {
  session: 'chat.workStatus.usage.limitReset.session',
  weekly: 'chat.workStatus.usage.limitReset.weekly',
  general: 'chat.workStatus.usage.limitReset.general',
} as const;

const LimitResetRow: React.FC<{
  group: UsageProviderGroup;
  reset: UsageLimitReset;
  account: string;
  machine: QuotaMachine;
  onSettled: () => Promise<void>;
}> = ({ group, reset, account, machine, onSettled }) => {
  const { t } = useI18n();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const label = reset.kind === 'model'
    ? t('chat.workStatus.usage.limitReset.model', { model: reset.model ?? '' })
    : t(LIMIT_RESET_LABEL_KEY[reset.kind]);
  const endsShort = formatQuotaResetShort(reset.expiresAt, null, timeFormatPreference);
  const endsFull = formatQuotaResetLabel(reset.expiresAt, null, timeFormatPreference);
  const spend = useLimitResetButton(group, reset, { account, machine, onSettled });
  return (
    <>
    <WorkStatusRow
      leading={<span aria-hidden className="size-[13px] shrink-0" />}
      muted
      label={(
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate">{label}</span>
          {endsShort ? (
            <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
              {t('chat.workStatus.usage.limitReset.until', { date: endsShort })}
            </span>
          ) : null}
        </span>
      )}
      tooltip={(
        <span className="flex flex-col gap-0.5">
          <span>{label}</span>
          {endsFull ? <span>{t('chat.workStatus.usage.limitReset.until', { date: endsFull })}</span> : null}
        </span>
      )}
      value={(
        <span className="inline-flex items-center gap-1">
          {spend.button}
          <WorkStatusValue tone="muted">{reset.count}</WorkStatusValue>
        </span>
      )}
    />
    {spend.dialog}
    </>
  );
};

const accountSourceNames = {
  'claude-code': 'Claude Code',
  'claude-env': 'CLAUDE_CODE_OAUTH_TOKEN',
  'codex-cli': 'Codex CLI',
};

const UsageProviderRows: React.FC<React.PropsWithChildren<{
  group: UsageProviderGroup;
  limitResetRows: number;
  className?: string;
}>> = ({ group, limitResetRows, className, children }) => {
  const bodyId = React.useId();
  const touch = React.useContext(WorkStatusTouchContext);
  const sectionId = `usage:provider:${group.providerId}`;
  const expanded = useUIStore((state) => state.workStatusExpandedSections[sectionId]) ?? true;
  const setExpanded = useUIStore((state) => state.setWorkStatusSectionExpanded);
  const { t } = useI18n();
  const hasRows = group.rows.length > 0 || limitResetRows > 0;
  const status = hasRows ? null : group.status;
  const source = group.accountSource ? accountSourceNames[group.accountSource] : null;
  const detail = group.accountLabel ?? source;
  const sourceHint = source && t(group.accountLabel ? 'chat.workStatus.usageSource.readFrom' : 'chat.workStatus.usageSource.unknownAccount', { source });

  return (
    <>
      <WorkStatusRow
        className={className}
        leading={<QuotaProviderLogo providerId={group.providerId} className="size-[0.8125rem] shrink-0 text-muted-foreground" tint />}
        label={status ? (
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-foreground">{group.providerName}</span>
            <span dir="auto" className="ms-auto max-w-[calc(100%-2rem)] shrink-0 truncate">{status}</span>
          </span>
        ) : (
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-foreground">{group.providerName}</span>
            {detail ? (
              <span dir="auto" className="min-w-0 shrink-[9999] truncate">{detail}</span>
            ) : null}
          </span>
        )}
        tooltip={status ?? (sourceHint ? (
          <span className="flex flex-col">
            {group.accountLabel ? <span dir="auto">{group.accountLabel}</span> : null}
            <span>{sourceHint}</span>
          </span>
        ) : group.accountLabel || (isExtensionQuotaProviderId(group.providerId) ? group.providerName : undefined))}
        onClick={hasRows ? () => setExpanded(sectionId, !expanded) : undefined}
        expanded={hasRows ? expanded : undefined}
        controlsId={hasRows ? bodyId : undefined}
        value={hasRows ? <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} className={cn(touch ? 'size-3.5' : 'size-[0.8125rem]', 'text-muted-foreground rtl:-scale-x-100')} /> : undefined}
      />
      {hasRows ? <div id={bodyId} hidden={!expanded}>{children}</div> : null}
    </>
  );
};

export const WorkStatusUsageSection: React.FC<{ visible?: boolean; directory: string | null }> = ({ visible = true, directory }) => {
  const { t } = useI18n();
  const machine: QuotaMachine = nodeIdOfLocation(directory);
  const groups = useUsageProviderGroups(machine);
  const displayMode = useQuotaStore((state) => state.displayMode);
  const isLoading = useQuotaScope(machine, (scope) => scope.isLoading);
  const loadedRuntimeKey = useQuotaScope(machine, (scope) => scope.loadedRuntimeKey);
  const stale = useQuotaScope(machine, (scope) => scope.unavailable !== null);
  const dropdownProviderIds = useQuotaDropdownProviderIds(machine);
  const fetchQuotas = useQuotaStore((state) => state.fetchQuotas);
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const currentProviderId = useConfigStore((state) => state.currentProviderId);
  const expanded = useUIStore((state) => state.workStatusExpandedSections.usage === true);
  const providerIds = React.useMemo(() => groups.map((group) => group.providerId), [groups]);
  const limitResets = useLimitResets(machine, providerIds, visible && expanded);

  useQuotaAutoRefresh(visible && (groups.length > 0 || loadedRuntimeKey === null), false, machine);

  React.useEffect(() => {
    if (groups.length === 0) return;
    preloadProviderLogos(groups.map((group) => group.providerId).filter((id) => !isExtensionQuotaProviderId(id)));
  }, [groups]);

  useReportWorkStatusPresence('usage', groups.length > 0);

  if (groups.length === 0) return null;

  const modeLabel = displayMode === 'remaining'
    ? t('header.services.remaining')
    : t('header.services.used');

  const headline = pickUsageHeadline(groups, currentProviderId);
  const headlineMetric = headline
    ? formatQuotaWindowValueLabel(
      headline.row.window,
      displayMode === 'remaining' ? headline.row.window.remainingPercent : headline.row.window.usedPercent,
      t,
      displayMode,
    )
    : null;

  return (
    <WorkStatusCollapsibleSection
      id="usage"
      title={t('chat.workStatus.section.usage')}
      icon="timer"
      summary={(
        <span className="flex min-w-0 items-center justify-end gap-1.5">
          {stale ? t('header.services.lastKnown') : headline && headlineMetric && headlineMetric !== '-' ? (
            <>
              <span className="min-w-0 shrink-[9999] truncate">{headline.row.label}</span>
              <span className="min-w-0 truncate">
                <WorkStatusValue tone={usageValueTone(headline.row.window) === 'muted' ? 'default' : usageValueTone(headline.row.window)}>{compactQuotaValueLabel(headlineMetric)}</WorkStatusValue>
              </span>
            </>
          ) : modeLabel}
        </span>
      )}
      titleAction={(
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Button
                size="icon"
                variant="ghost"
                className="size-6 shrink-0 text-muted-foreground"
                onClick={() => {
                  void fetchQuotas(dropdownProviderIds, { machine });
                  if (expanded) void limitResets.refresh();
                }}
                aria-label={t('settings.usage.sidebar.actions.refreshAria')}
                disabled={isLoading}
              >
                <Icon name="refresh" className={cn('size-[0.8125rem]', isLoading && 'animate-spin')} />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>{t('settings.usage.sidebar.actions.refreshTitle')}</TooltipContent>
        </Tooltip>
      )}
    >
      {groups.map((group, groupIndex) => {
        const resetList = limitResets.lists[group.providerId];
        return (
        <UsageProviderRows key={group.providerId} group={group} limitResetRows={resetList?.limitResets.length ?? 0} className={groupIndex > 0 ? 'mt-2' : undefined}>
          {group.rows.map((row) => {
            const displayPercent = displayMode === 'remaining'
              ? row.window.remainingPercent
              : row.window.usedPercent;
            const metricLabel = formatQuotaWindowValueLabel(row.window, displayPercent, t, displayMode);
            const shownMetric = compactQuotaValueLabel(metricLabel);
            const resetFallback = row.window.resetAfterFormatted ?? row.window.resetAtFormatted;
            const { providerId } = group;
            const { resetAt } = row.window;
            const resetLabel = formatQuotaResetShort(resetAt, resetFallback, timeFormatPreference, { providerId });
            const resetFull = formatQuotaResetLabel(resetAt, resetFallback, timeFormatPreference, providerId);
            const rowLabel = row.subtitle ? `${row.subtitle} · ${row.label}` : row.label;
            const tooltipLines = [
              shownMetric !== metricLabel ? `${rowLabel}: ${metricLabel}` : null,
              resetFull && resetFull !== resetLabel ? resetFull : null,
            ].filter((line): line is string => line !== null);
            return (
              <WorkStatusRow
                key={`${group.providerId}-${row.key}`}
                leading={<span aria-hidden className="size-[0.8125rem] shrink-0" />}
                muted
                label={(
                  <span className="inline-flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate">{rowLabel}</span>
                    {resetLabel ? (
                      <span className="shrink-0 text-[0.6875rem] text-muted-foreground">{resetLabel}</span>
                    ) : null}
                  </span>
                )}
                tooltip={tooltipLines.length > 0 ? (
                  <span className="flex flex-col gap-0.5">{tooltipLines.map((line) => <span key={line}>{line}</span>)}</span>
                ) : undefined}
                value={metricLabel === '-' ? undefined : (
                  <span className="inline-flex items-center gap-1">
                    <UsageGiftResetButton window={row.window} providerId={group.providerId} machine={machine} />
                    <WorkStatusValue tone={usageValueTone(row.window)}>{shownMetric}</WorkStatusValue>
                  </span>
                )}
              />
            );
          })}
          {resetList?.limitResets.map((reset) => (
            <LimitResetRow
              key={`${group.providerId}-reset-${reset.kind}-${reset.model ?? ''}`}
              group={group}
              reset={reset}
              account={resetList.account}
              machine={machine}
              onSettled={() => limitResets.refresh(group.providerId)}
            />
          ))}
        </UsageProviderRows>
        );
      })}
    </WorkStatusCollapsibleSection>
  );
};

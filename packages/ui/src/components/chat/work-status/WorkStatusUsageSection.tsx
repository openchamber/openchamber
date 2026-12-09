import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { QuotaProviderLogo } from '@/components/usage/QuotaProviderLogo';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { preloadProviderLogos } from '@/hooks/useProviderLogo';
import { useIsVSCodeRuntime } from '@/hooks/useRuntimeAPIs';
import { useQuotaRetryElapsed, useWorkStatusAccounts } from '@/hooks/useWorkStatusAccounts';
import { compactQuotaValueLabel, formatQuotaResetLabel, formatQuotaResetRelative, formatQuotaResetShort, formatQuotaWindowValueLabel, isExtensionQuotaProviderId } from '@/lib/quota';
import { useQuotaAutoRefresh, useQuotaDropdownProviderIds, useQuotaProviders, useQuotaScope, useQuotaStore, type QuotaMachine } from '@/stores/useQuotaStore';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { selectSettingsTarget, settingsTarget } from '@/lib/settings/machine-target';
import { useUIStore } from '@/stores/useUIStore';
import { usageRows, useUsageProviderGroups, type UsageLimitRow, type UsageProviderGroup } from '@/components/usage/usageGroups';
import { UsageGiftResetButton } from '@/components/usage/UsageGiftResetButton';
import { useLimitResetButton } from '@/components/usage/UsageLimitResetButton';
import { useLimitResets } from '@/hooks/useLimitResets';
import { useConfigStore } from '@/stores/useConfigStore';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';
import type { QuotaProviderId, UsageLimitReset } from '@/types';
import type { QuotaAccountUsage } from '@/lib/quota/fetchQuota';
import { pickUsageHeadline } from './usageHeadline';
import { WorkStatusRow, WorkStatusCollapsibleSection, WorkStatusValue } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';
import { WorkStatusTouchContext } from './touchContext';
import { usageValueTone } from './usageValueTone';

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

const READING_MAX_AGE_MS = 3 * 60 * 1000;

type DisplayMode = 'usage' | 'remaining';

const UsageProviderFold: React.FC<React.PropsWithChildren<{
  providerId: QuotaProviderId;
  label: React.ReactNode;
  tooltip?: React.ReactNode;
  foldable: boolean;
  className?: string;
}>> = ({ providerId, label, tooltip, foldable, className, children }) => {
  const bodyId = React.useId();
  const touch = React.useContext(WorkStatusTouchContext);
  const sectionId = `usage:provider:${providerId}`;
  const expanded = useUIStore((state) => state.workStatusExpandedSections[sectionId]) ?? true;
  const setExpanded = useUIStore((state) => state.setWorkStatusSectionExpanded);

  return (
    <>
      <WorkStatusRow
        className={className}
        leading={<QuotaProviderLogo providerId={providerId} className="size-[0.8125rem] shrink-0 text-muted-foreground" tint />}
        label={label}
        tooltip={tooltip}
        onClick={foldable ? () => setExpanded(sectionId, !expanded) : undefined}
        expanded={foldable ? expanded : undefined}
        controlsId={foldable ? bodyId : undefined}
        value={foldable ? <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} className={cn(touch ? 'size-3.5' : 'size-[0.8125rem]', 'text-muted-foreground rtl:-scale-x-100')} /> : undefined}
      />
      {foldable ? <div id={bodyId} hidden={!expanded}>{children}</div> : null}
    </>
  );
};

const UsageProviderRows: React.FC<React.PropsWithChildren<{
  group: UsageProviderGroup;
  limitResetRows: number;
  className?: string;
}>> = ({ group, limitResetRows, className, children }) => {
  const { t } = useI18n();
  const hasRows = group.rows.length > 0 || limitResetRows > 0;
  const status = hasRows ? null : group.status;
  const source = group.accountSource ? accountSourceNames[group.accountSource] : null;
  const detail = group.accountLabel ?? source;
  const sourceHint = source && t(group.accountLabel ? 'chat.workStatus.usageSource.readFrom' : 'chat.workStatus.usageSource.unknownAccount', { source });

  return (
    <UsageProviderFold
      providerId={group.providerId}
      className={className}
      foldable={hasRows}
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
    >
      {children}
    </UsageProviderFold>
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
  const currentProviderId = useConfigStore((state) => state.currentProviderId);
  const usageExpanded = useUIStore((state) => state.workStatusExpandedSections.usage);
  const setSectionExpanded = useUIStore((state) => state.setWorkStatusSectionExpanded);
  const isVSCode = useIsVSCodeRuntime();
  const [accountMode, setAccountMode] = React.useState(false);
  const requestedProviders = dropdownProviderIds.filter((id) => !isExtensionQuotaProviderId(id)).join(',');
  const hasAccountMode = !isVSCode && machine === null && requestedProviders !== '';
  const showAccounts = hasAccountMode && accountMode;
  const canOpenParkedAccounts = hasAccountMode && loadedRuntimeKey !== null;
  const toggleAccounts = () => {
    setAccountMode(!showAccounts);
    if (!showAccounts) setSectionExpanded('usage', true);
  };
  const { snapshot, refresh } = useWorkStatusAccounts(visible && showAccounts && usageExpanded === true, requestedProviders, machine);
  const refreshing = showAccounts ? snapshot?.status === 'loading' : isLoading;
  const providerIds = React.useMemo(() => groups.map((group) => group.providerId), [groups]);
  const limitResets = useLimitResets(machine, providerIds, visible && !showAccounts && usageExpanded === true);

  useQuotaAutoRefresh(visible && !showAccounts && (groups.length > 0 || loadedRuntimeKey === null), false, machine);

  React.useEffect(() => {
    if (groups.length === 0) return;
    preloadProviderLogos(groups.map((group) => group.providerId).filter((id) => !isExtensionQuotaProviderId(id)));
  }, [groups]);

  useReportWorkStatusPresence('usage', showAccounts || canOpenParkedAccounts || groups.length > 0);

  if (!showAccounts && groups.length === 0) {
    return canOpenParkedAccounts ? (
      <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={toggleAccounts}>
        <Icon name="team" className="size-[0.8125rem]" />
        {t('chat.workStatus.usageAccounts.toggle')}
      </Button>
    ) : null;
  }

  const modeLabel = displayMode === 'remaining'
    ? t('header.services.remaining')
    : t('header.services.used');

  const headline = showAccounts ? null : pickUsageHeadline(groups, currentProviderId);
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
      titleAction={<>
        {hasAccountMode ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="size-6 shrink-0 text-muted-foreground aria-pressed:bg-interactive-selection aria-pressed:text-interactive-selection-foreground"
                aria-label={t('chat.workStatus.usageAccounts.toggle')}
                aria-pressed={showAccounts}
                onClick={toggleAccounts}
              >
                <Icon name="team" className="size-[0.8125rem]" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>{t('chat.workStatus.usageAccounts.toggle')}</TooltipContent>
          </Tooltip>
        ) : null}
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Button
                size="icon"
                variant="ghost"
                className="size-6 shrink-0 text-muted-foreground"
                onClick={showAccounts ? refresh : () => {
                  void fetchQuotas(dropdownProviderIds, { machine });
                  if (usageExpanded) void limitResets.refresh();
                }}
                aria-label={t('settings.usage.sidebar.actions.refreshAria')}
                disabled={refreshing || (showAccounts && !usageExpanded)}
              >
                <Icon name="refresh" className={cn('size-[0.8125rem]', refreshing && 'animate-spin')} />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>{t('settings.usage.sidebar.actions.refreshTitle')}</TooltipContent>
        </Tooltip>
      </>}
    >
      {showAccounts && (!snapshot || snapshot.status !== 'ready') ? (
        <WorkStatusRow
          muted
          label={snapshot?.status === 'error'
            ? t('chat.workStatus.usageAccounts.refreshError')
            : t('chat.workStatus.usageAccounts.loading')}
        />
      ) : null}
      {showAccounts && snapshot?.accounts ? (
        <AccountGroups accounts={snapshot.accounts} displayMode={displayMode} failed={snapshot.status === 'error'} machine={machine} />
      ) : null}
      {showAccounts && snapshot?.status === 'ready' && !snapshot.accounts?.length ? (
        <WorkStatusRow muted label={t('chat.workStatus.usageAccounts.empty')} />
      ) : null}
      {!showAccounts && groups.map((group, groupIndex) => {
        const resetList = limitResets.lists[group.providerId];
        return (
          <UsageProviderRows key={group.providerId} group={group} limitResetRows={resetList?.limitResets.length ?? 0} className={groupIndex > 0 ? 'mt-2' : undefined}>
            <UsageRows providerId={group.providerId} rows={group.rows} displayMode={displayMode} giftResetMachine={machine} />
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

function openProviderAccounts(integrationId: string | undefined, machine: QuotaMachine) {
  if (settingsTarget('opencode').machine !== machine) selectSettingsTarget('opencode', machine, null);
  const ui = useUIStore.getState();
  ui.setSettingsProvidersOpenRequested(integrationId ?? null);
  ui.openSettingsAt('providers', integrationId ? 'providers.auth' : null);
}

function CooldownHint({ retryAt }: { retryAt: number }) {
  const { t } = useI18n();
  const elapsed = useQuotaRetryElapsed(retryAt);
  return elapsed ? t('chat.workStatus.usageAccounts.rateLimited')
    : t('chat.workStatus.usageAccounts.cooldown', { time: new Date(retryAt).toLocaleString(getCurrentIntlLocale()) });
}

function AccountGroups({ accounts, displayMode, failed, machine }: {
  accounts: QuotaAccountUsage[];
  displayMode: DisplayMode;
  failed: boolean;
  machine: QuotaMachine;
}) {
  const { t } = useI18n();
  const now = useMinuteTickerNow(accounts.some(({ status, reading }) => status === 'fresh' && reading !== null));
  const locale = getCurrentIntlLocale();
  const enterpriseLocked = useEnterpriseMode();
  const reconnectLabel = t(enterpriseLocked ? 'settings.providers.accounts.title' : 'chat.workStatus.usageAccounts.reconnect');
  const providers = useQuotaProviders(machine);
  const selectedModels = useQuotaStore((state) => state.selectedModels);
  return providers.filter(({ id }) => accounts.some(({ providerId }) => providerId === id)).map((provider, providerIndex) => (
    <UsageProviderFold
      key={provider.id}
      providerId={provider.id}
      className={providerIndex > 0 ? 'mt-2' : undefined}
      foldable
      label={<span className="min-w-0 truncate text-foreground">{provider.name}</span>}
    >
      {accounts.filter(({ providerId }) => providerId === provider.id).map(({ id, integrationId, label, status, reading, retryAt }) => {
        const rows = usageRows(provider.id, reading?.usage, selectedModels[provider.id] ?? []);
        const stale = reading !== null && (status !== 'fresh' || failed || now - reading.fetchedAt >= READING_MAX_AGE_MS);
        const message = status === 'expired' ? t('chat.workStatus.usageAccounts.expired')
          : status === 'unsupported' ? t('chat.workStatus.usageAccounts.unsupported')
            : status === 'missing' ? t('chat.workStatus.usageAccounts.missing')
              : status === 'transient' ? t('chat.workStatus.usageAccounts.refreshError')
                : status === 'cooldown' ? t('chat.workStatus.usageAccounts.rateLimited')
                  : rows.length === 0 ? t('header.services.noRateLimitsReported') : null;
        const sampledAt = reading && new Date(reading.fetchedAt).toLocaleString(locale);
        const freshnessReason = status === 'expired' ? message
          : status === 'cooldown'
            ? retryAt === undefined ? message : <CooldownHint retryAt={retryAt} />
            : failed || status === 'transient' ? t('chat.workStatus.usageAccounts.refreshError') : null;
        return (
          <React.Fragment key={id}>
            <WorkStatusRow
              leading={<span aria-hidden className="size-[0.8125rem] shrink-0" />}
              label={(
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-foreground" dir="auto">{label}</span>
                  {reading?.planLabel ? (
                    <>
                      <span aria-hidden>·</span>
                      <span className="max-w-[40%] shrink-0 truncate text-muted-foreground" dir="auto">{reading.planLabel}</span>
                    </>
                  ) : null}
                </span>
              )}
              value={stale ? <WorkStatusValue tone="warning">{t('chat.workStatus.usageAccounts.stale')}</WorkStatusValue> : undefined}
              tooltip={sampledAt || freshnessReason ? (
                <span className="flex flex-col gap-0.5">
                  {sampledAt ? <span>{t('chat.workStatus.usageAccounts.sampledAt', { time: sampledAt })}</span> : null}
                  {freshnessReason ? <span>{freshnessReason}</span> : null}
                </span>
              ) : undefined}
            />
            {message ? (
              <WorkStatusRow
                leading={<span aria-hidden className="size-[0.8125rem] shrink-0" />}
                label={status === 'expired' ? (
                  <>
                    {message}{' '}
                    <span className="underline underline-offset-2">{reconnectLabel}</span>
                  </>
                ) : message}
                onClick={status === 'expired' ? () => openProviderAccounts(integrationId, machine) : undefined}
                ariaLabel={status === 'expired' ? `${message} ${reconnectLabel} · ${provider.name} · ${label}` : undefined}
                tooltip={status === 'expired' || freshnessReason ? undefined : message}
                muted
              />
            ) : null}
            <UsageRows providerId={provider.id} rows={rows} displayMode={displayMode} />
          </React.Fragment>
        );
      })}
    </UsageProviderFold>
  ));
}

function UsageRows({ providerId, rows, displayMode, giftResetMachine }: {
  providerId: QuotaProviderId;
  rows: UsageLimitRow[];
  displayMode: DisplayMode;
  giftResetMachine?: QuotaMachine;
}) {
  const { t } = useI18n();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const resetDisplay = useQuotaStore((state) => state.resetDisplay);
  const now = useMinuteTickerNow(resetDisplay === 'relative');
  return rows.map((row) => {
    const displayPercent = displayMode === 'remaining' ? row.window.remainingPercent : row.window.usedPercent;
    const metricLabel = formatQuotaWindowValueLabel(row.window, displayPercent, t, displayMode);
    const shownMetric = compactQuotaValueLabel(metricLabel);
    const resetFallback = row.window.resetAfterFormatted ?? row.window.resetAtFormatted;
    const { resetAt } = row.window;
    const resetLabel = (resetDisplay === 'relative' ? formatQuotaResetRelative(resetAt, { now }) : null)
      ?? formatQuotaResetShort(resetAt, resetFallback, timeFormatPreference, { providerId });
    const resetFull = formatQuotaResetLabel(resetAt, resetFallback, timeFormatPreference, providerId);
    const rowLabel = row.subtitle ? `${row.subtitle} · ${row.label}` : row.label;
    const tooltipLines = [
      shownMetric !== metricLabel ? `${rowLabel}: ${metricLabel}` : null,
      resetFull && resetFull !== resetLabel ? resetFull : null,
    ].filter((line): line is string => line !== null);
    return (
      <WorkStatusRow
        key={row.key}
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
            {giftResetMachine !== undefined ? <UsageGiftResetButton window={row.window} providerId={providerId} machine={giftResetMachine} /> : null}
            <WorkStatusValue tone={usageValueTone(row.window)}>{shownMetric}</WorkStatusValue>
          </span>
        )}
      />
    );
  });
}

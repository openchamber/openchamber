import React from 'react';
import { DndContext, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { QuotaProviderLogo } from '@/components/usage/QuotaProviderLogo';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { preloadProviderLogos } from '@/hooks/useProviderLogo';
import { useIsVSCodeRuntime } from '@/hooks/useRuntimeAPIs';
import { useHasSeveralReadableAccounts, useQuotaRetryElapsed, useWorkStatusAccounts } from '@/hooks/useWorkStatusAccounts';
import { compactQuotaValueLabel, formatQuotaResetLabel, formatQuotaResetRelative, formatQuotaResetShort, formatQuotaWindowValueLabel, isExtensionQuotaProviderId } from '@/lib/quota';
import { useQuotaAutoRefresh, useQuotaDropdownProviderIds, useQuotaProviders, useQuotaScope, useQuotaStore, type QuotaMachine } from '@/stores/useQuotaStore';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { selectSettingsTarget, settingsTarget } from '@/lib/settings/machine-target';
import { useUIStore } from '@/stores/useUIStore';
import { usageRows, useUsageProviderGroups, type UsageLimitRow, type UsageProviderGroup } from '@/components/usage/usageGroups';
import { UsageGiftResetButton } from '@/components/usage/UsageGiftResetButton';
import { UsageLimitResetButton } from '@/components/usage/UsageLimitResetButton';
import { useLimitResets } from '@/hooks/useLimitResets';
import { useConfigStore } from '@/stores/useConfigStore';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';
import { updateDesktopSettings } from '@/lib/persistence';
import type { QuotaProviderId, UsageLimitReset } from '@/types';
import type { LimitResetList } from '@/lib/quota/fetchQuota';
import type { QuotaAccountUsage } from '@/lib/quota/fetchQuota';
import { pickProviderGlanceRow, pickUsageHeadline } from './usageHeadline';
import { placeLimitResets } from './limitResetPlacement';
import { WorkStatusRow, WorkStatusRowFold, WorkStatusCollapsibleSection, WorkStatusValue } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';
import { WorkStatusTouchContext } from './touchContext';
import { usageValueTone } from './usageValueTone';

const accountSourceNames = {
  'claude-code': 'Claude Code',
  'claude-env': 'CLAUDE_CODE_OAUTH_TOKEN',
  'codex-cli': 'Codex CLI',
};

const READING_MAX_AGE_MS = 3 * 60 * 1000;
const PROVIDERS_SHOWN = 3;

type DisplayMode = 'usage' | 'remaining';

const UsageProviderFold: React.FC<React.PropsWithChildren<{
  providerId: QuotaProviderId;
  label: React.ReactNode;
  glance?: React.ReactNode;
  tooltip?: React.ReactNode;
  foldable: boolean;
  sortable?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
}>> = ({ providerId, label, glance, tooltip, foldable, sortable = false, onClick, ariaLabel, children }) => {
  const bodyId = React.useId();
  const touch = React.useContext(WorkStatusTouchContext);
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: providerId, disabled: !sortable });
  const sectionId = `usage:provider:${providerId}`;
  const expanded = useUIStore((state) => state.workStatusExpandedSections[sectionId]) ?? false;
  const setExpanded = useUIStore((state) => state.setWorkStatusSectionExpanded);

  return (
    <div
      ref={setNodeRef}
      {...(sortable ? listeners : undefined)}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
      className={cn(foldable && expanded && 'mb-2 last:mb-0', isDragging && 'relative z-10 rounded-lg bg-background shadow-[var(--oc-elevation-raised)]')}
    >
      <WorkStatusRow
        leading={<QuotaProviderLogo providerId={providerId} className="size-[0.8125rem] shrink-0 text-muted-foreground" tint />}
        label={foldable && !expanded && glance ? glance : label}
        tooltip={tooltip}
        onClick={foldable ? () => setExpanded(sectionId, !expanded) : onClick}
        ariaLabel={foldable ? undefined : ariaLabel}
        expanded={foldable ? expanded : undefined}
        controlsId={foldable ? bodyId : undefined}
        value={foldable && (expanded || !glance) ? <Icon name="arrow-right-s" className={cn(touch ? 'size-3.5' : 'size-[0.8125rem]', 'text-muted-foreground transition-transform duration-150 motion-reduce:transition-none', expanded && 'rotate-90 rtl:-rotate-90')} /> : undefined}
      />
      {foldable ? <div id={bodyId} hidden={!expanded} className="oc-status-reveal">{children}</div> : null}
    </div>
  );
};

const CompactProviderGroup: React.FC<{
  group: UsageProviderGroup;
  resetList: LimitResetList | undefined;
  displayMode: DisplayMode;
  machine: QuotaMachine;
  onResetsSettled: () => Promise<void>;
  sortable?: boolean;
}> = ({ group, resetList, displayMode, machine, onResetsSettled, sortable }) => {
  const { t } = useI18n();
  const enterpriseLocked = useEnterpriseMode();
  const resets = resetList?.limitResets ?? [];
  const placement = placeLimitResets(group.rows, resets);
  const hasRows = group.rows.length > 0 || placement.unplaced.length > 0;
  const status = hasRows ? null : group.status;
  const loginExpired = !hasRows && group.loginExpired !== null;
  const expiredLabel = t('chat.workStatus.usageAccounts.expired');
  const reconnectLabel = t(enterpriseLocked ? 'settings.providers.accounts.title' : 'chat.workStatus.usageAccounts.reconnect');
  const reconnectAria = `${expiredLabel} ${reconnectLabel} · ${group.providerName}`;
  const expiredText = <>{expiredLabel}{' '}<span className="underline underline-offset-2">{reconnectLabel}</span></>;
  const reconnect = () => openProviderAccounts(group.loginExpired === 'claude-code' ? 'claude-agent' : undefined, machine);
  const staleSince = hasRows ? group.staleSince : null;
  const source = group.accountSource ? accountSourceNames[group.accountSource] : null;
  const detail = group.accountLabel ?? source;
  const sourceHint = source && t(group.accountLabel ? 'chat.workStatus.usageSource.readFrom' : 'chat.workStatus.usageSource.unknownAccount', { source });
  const staleHint = staleSince === null ? null : (
    <span className="flex flex-col gap-0.5">
      <span>{t('chat.workStatus.usageAccounts.sampledAt', { time: new Date(staleSince).toLocaleString(getCurrentIntlLocale()) })}</span>
      {group.status ? <span>{group.status}</span> : null}
    </span>
  );
  const resetButton = (reset: UsageLimitReset) => (
    <UsageLimitResetButton
      key={`${reset.kind}-${reset.model ?? ''}`}
      provider={group}
      reset={reset}
      account={resetList?.account ?? ''}
      machine={machine}
      onSettled={onResetsSettled}
    />
  );

  const glanceRow = hasRows && group.loginExpired === null ? pickProviderGlanceRow(group) : null;
  const providerName = <span className="min-w-0 truncate text-foreground">{group.providerName}</span>;
  return (
    <UsageProviderFold
      providerId={group.providerId}
      foldable={hasRows}
      sortable={sortable}
      glance={glanceRow ? <UsageGlance providerId={group.providerId} row={glanceRow} displayMode={displayMode} name={providerName} /> : undefined}
      onClick={loginExpired ? reconnect : undefined}
      ariaLabel={loginExpired ? reconnectAria : undefined}
      label={loginExpired ? (
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-foreground">{group.providerName}</span>
          <span dir="auto" className="ms-auto max-w-[calc(100%-2rem)] shrink-0 truncate">{expiredText}</span>
        </span>
      ) : status ? (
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
          {staleSince !== null ? (
            <WorkStatusValue tone="warning">{t('chat.workStatus.usageAccounts.stale')}</WorkStatusValue>
          ) : null}
        </span>
      )}
      tooltip={loginExpired ? `${expiredLabel} ${reconnectLabel}` : staleHint ?? status ?? (sourceHint ? (
        <span className="flex flex-col">
          {group.accountLabel ? <span dir="auto">{group.accountLabel}</span> : null}
          <span>{sourceHint}</span>
        </span>
      ) : group.accountLabel || (isExtensionQuotaProviderId(group.providerId) ? group.providerName : undefined))}
    >
      {group.loginExpired !== null ? (
        <WorkStatusRow
          leading={<span aria-hidden className="size-[0.8125rem] shrink-0" />}
          label={expiredText}
          onClick={reconnect}
          ariaLabel={reconnectAria}
          muted
        />
      ) : null}
      <UsageRows
        providerId={group.providerId}
        rows={group.rows}
        displayMode={displayMode}
        giftResetMachine={machine}
        actions={(row) => placement.byRow.get(row.key)?.map(resetButton)}
      />
      {placement.unplaced.length > 0 ? (
        <WorkStatusRow
          leading={<span aria-hidden className="size-[0.8125rem] shrink-0" />}
          muted
          label={t('chat.workStatus.usage.limitReset.general')}
          value={<span className="inline-flex items-center">{placement.unplaced.map(resetButton)}</span>}
        />
      ) : null}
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
  const accountsReachable = !isVSCode && machine === null && requestedProviders !== '';
  const hasAccountMode = useHasSeveralReadableAccounts(visible && accountsReachable, requestedProviders);
  const showAccounts = hasAccountMode && accountMode;
  const canOpenParkedAccounts = hasAccountMode && loadedRuntimeKey !== null;
  const toggleAccounts = () => {
    setAccountMode(!showAccounts);
    if (!showAccounts) setSectionExpanded('usage', true);
  };
  const { snapshot, refresh } = useWorkStatusAccounts(visible && showAccounts && usageExpanded === true, requestedProviders, machine);
  const refreshing = showAccounts ? snapshot?.status === 'loading' || isLoading : isLoading;
  const providerIds = React.useMemo(() => groups.map((group) => group.providerId), [groups]);
  const limitResets = useLimitResets(machine, providerIds, visible && usageExpanded === true);

  useQuotaAutoRefresh(visible && (groups.length > 0 || loadedRuntimeKey === null), false, machine);

  React.useEffect(() => {
    if (groups.length === 0) return;
    preloadProviderLogos(groups.map((group) => group.providerId).filter((id) => !isExtensionQuotaProviderId(id)));
  }, [groups]);

  useReportWorkStatusPresence('usage', showAccounts || canOpenParkedAccounts || groups.length > 0);

  if (!showAccounts && groups.length === 0) {
    return canOpenParkedAccounts ? (
      <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={toggleAccounts}>
        <Icon name="group" className="size-[0.8125rem]" />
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
  const compactGroup = (group: UsageProviderGroup, sortable = false) => (
    <CompactProviderGroup
      key={group.providerId}
      sortable={sortable}
      group={group}
      resetList={limitResets.lists[group.providerId]}
      displayMode={displayMode}
      machine={machine}
      onResetsSettled={() => limitResets.refresh(group.providerId)}
    />
  );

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
                className="size-6 shrink-0 text-muted-foreground aria-pressed:text-[var(--primary-text)] aria-pressed:hover:text-[var(--primary-text)]"
                aria-label={t('chat.workStatus.usageAccounts.toggle')}
                aria-pressed={showAccounts}
                onClick={toggleAccounts}
              >
                <Icon name="group" className="size-[0.8125rem]" />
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
                onClick={() => {
                  if (showAccounts) refresh();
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
      {showAccounts && snapshot?.status === 'error' ? (
        <WorkStatusRow muted label={t('chat.workStatus.usageAccounts.refreshError')} />
      ) : null}
      {showAccounts ? (
        <AccountView
          accounts={snapshot?.accounts ?? null}
          groups={groups}
          displayMode={displayMode}
          failed={snapshot?.status === 'error'}
          machine={machine}
          compactGroup={compactGroup}
        />
      ) : (
        <SortableProviders ids={providerIds}>
          <WorkStatusRowFold resetKey={machine} limit={PROVIDERS_SHOWN} rows={groups.map((group) => compactGroup(group, true))} />
        </SortableProviders>
      )}
    </WorkStatusCollapsibleSection>
  );
};

const SortableProviders: React.FC<React.PropsWithChildren<{ ids: QuotaProviderId[] }>> = ({ ids, children }) => {
  const orderDropdownProviders = useQuotaStore((state) => state.orderDropdownProviders);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.findIndex((id) => id === active.id);
    const to = ids.findIndex((id) => id === over.id);
    if (from === -1 || to === -1) return;
    void updateDesktopSettings({ usageDropdownProviders: orderDropdownProviders(arrayMove(ids, from, to)) });
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>{children}</SortableContext>
    </DndContext>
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

function AccountView({ accounts, groups, displayMode, failed, machine, compactGroup }: {
  accounts: QuotaAccountUsage[] | null;
  groups: UsageProviderGroup[];
  displayMode: DisplayMode;
  failed: boolean;
  machine: QuotaMachine;
  compactGroup: (group: UsageProviderGroup) => React.ReactNode;
}) {
  const providers = useQuotaProviders(machine);
  const readable = (accounts ?? []).filter(({ status }) => status !== 'unsupported');
  const groupById = new Map(groups.map((group) => [group.providerId, group]));
  const shown = providers.filter(({ id }) => groupById.has(id) || readable.some(({ providerId }) => providerId === id));
  return shown.map((provider) => {
    const own = readable.filter(({ providerId }) => providerId === provider.id);
    const group = groupById.get(provider.id);
    if (own.length === 0 && group) return compactGroup(group);
    return (
      <UsageProviderFold
        key={provider.id}
        providerId={provider.id}
        foldable
        label={<span className="min-w-0 truncate text-foreground">{provider.name}</span>}
      >
        <ProviderAccounts providerId={provider.id} accounts={own} displayMode={displayMode} failed={failed} machine={machine} providerName={provider.name} />
      </UsageProviderFold>
    );
  });
}

function ProviderAccounts({ providerId, providerName, accounts, displayMode, failed, machine }: {
  providerId: QuotaProviderId;
  providerName: string;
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
  const selectedModels = useQuotaStore((state) => state.selectedModels);
  return accounts.map(({ id, integrationId, label, status, reading, retryAt }) => {
    const rows = usageRows(providerId, reading?.usage, selectedModels[providerId] ?? []);
    const stale = reading !== null && (status !== 'fresh' || failed || now - reading.fetchedAt >= READING_MAX_AGE_MS);
    const message = status === 'expired' ? t('chat.workStatus.usageAccounts.expired')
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
            ariaLabel={status === 'expired' ? `${message} ${reconnectLabel} · ${providerName} · ${label}` : undefined}
            tooltip={status === 'expired' || freshnessReason ? undefined : message}
            muted
          />
        ) : null}
        <UsageRows providerId={providerId} rows={rows} displayMode={displayMode} />
      </React.Fragment>
    );
  });
}

type UsageRowTextSettings = {
  t: ReturnType<typeof useI18n>['t'];
  displayMode: DisplayMode;
  timeFormatPreference: ReturnType<typeof useUIStore.getState>['timeFormatPreference'];
  resetDisplay: ReturnType<typeof useQuotaStore.getState>['resetDisplay'];
  now: number;
};

const useUsageRowTextSettings = (displayMode: DisplayMode): UsageRowTextSettings => {
  const { t } = useI18n();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const resetDisplay = useQuotaStore((state) => state.resetDisplay);
  const now = useMinuteTickerNow(resetDisplay === 'relative');
  return { t, displayMode, timeFormatPreference, resetDisplay, now };
};

function describeUsageRow(providerId: QuotaProviderId, row: UsageLimitRow, settings: UsageRowTextSettings) {
  const { t, displayMode, timeFormatPreference, resetDisplay, now } = settings;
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
  return { metricLabel, shownMetric, resetLabel, rowLabel, tooltipLines };
}

const UsageRowLabel: React.FC<{ label: string; reset: string | null }> = ({ label, reset }) => (
  <span className="inline-flex min-w-0 items-baseline gap-1.5">
    <span className="truncate">{label}</span>
    {reset ? (
      <span className="shrink-0 text-[0.6875rem] text-muted-foreground">{reset}</span>
    ) : null}
  </span>
);

const UsageTooltipLines: React.FC<{ lines: string[] }> = ({ lines }) => (
  <span className="flex flex-col gap-0.5">{lines.map((line) => <span key={line}>{line}</span>)}</span>
);

function UsageRows({ providerId, rows, displayMode, giftResetMachine, actions }: {
  providerId: QuotaProviderId;
  rows: UsageLimitRow[];
  displayMode: DisplayMode;
  giftResetMachine?: QuotaMachine;
  actions?: (row: UsageLimitRow) => React.ReactNode;
}) {
  const settings = useUsageRowTextSettings(displayMode);
  return rows.map((row) => {
    const { metricLabel, shownMetric, resetLabel, rowLabel, tooltipLines } = describeUsageRow(providerId, row, settings);
    const rowActions = actions?.(row);
    return (
      <WorkStatusRow
        key={row.key}
        leading={<span aria-hidden className="size-[0.8125rem] shrink-0" />}
        muted
        label={<UsageRowLabel label={rowLabel} reset={resetLabel} />}
        tooltip={tooltipLines.length > 0 ? <UsageTooltipLines lines={tooltipLines} /> : undefined}
        value={metricLabel === '-' && !rowActions ? undefined : (
          <span className="inline-flex items-center gap-1">
            {rowActions}
            {giftResetMachine !== undefined ? <UsageGiftResetButton window={row.window} providerId={providerId} machine={giftResetMachine} /> : null}
            {metricLabel === '-' ? null : <WorkStatusValue tone={usageValueTone(row.window)}>{shownMetric}</WorkStatusValue>}
          </span>
        )}
      />
    );
  });
}

const UsageGlance: React.FC<{ providerId: QuotaProviderId; row: UsageLimitRow; displayMode: DisplayMode; name: React.ReactNode }> = ({ providerId, row, displayMode, name }) => {
  const settings = useUsageRowTextSettings(displayMode);
  const { shownMetric, resetLabel, rowLabel, metricLabel } = describeUsageRow(providerId, row, settings);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
        {name}
        <span className="min-w-0 shrink-[9999] truncate text-muted-foreground">{rowLabel}</span>
        {resetLabel ? <span className="shrink-0 text-[0.6875rem] text-muted-foreground">{resetLabel}</span> : null}
      </span>
      {metricLabel === '-' ? null : <WorkStatusValue tone={usageValueTone(row.window)}>{shownMetric}</WorkStatusValue>}
    </span>
  );
};

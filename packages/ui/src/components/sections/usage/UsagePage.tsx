import React from 'react';
import { UsageCard } from './UsageCard';
import { QuotaCredentials } from './QuotaCredentials';
import { ClaudeCodeSignIn } from './ClaudeCodeSignIn';
import { ConsoleBudgetsSection } from './ConsoleBudgetsSection';
import { useQuotaAutoRefresh, useQuotaDropdownProviderIds, useQuotaProviders, useQuotaScope, useQuotaStore } from '@/stores/useQuotaStore';
import { retryMachine } from '@/lib/locations/nodes-api';
import { SettingsMachineUnavailable, type MachineUnavailableReason } from '@/components/sections/shared/SettingsMachineUnavailable';
import { useUsageMachine } from './useUsageMachine';
import { updateDesktopSettings } from '@/lib/persistence';
import { QuotaProviderLogo } from '@/components/usage/QuotaProviderLogo';
import { selectVisibleModelNames, toggleVisibleModel } from '@/components/usage/usageModelSelection';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import type { UsageWindows, QuotaProviderId } from '@/types';
import { getAllModelFamilies, sortModelFamilies, groupModelsByFamilyWithGetter } from '@/lib/quota/model-families';
import { Icon } from "@/components/icon/Icon";
import { useI18n } from '@/lib/i18n';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { cn } from '@/lib/utils';
import { formatTimeForPreference } from '@/lib/timeFormat';
import { useUIStore, type TimeFormatPreference } from '@/stores/useUIStore';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import {
  SettingsSection,
  SettingsCheckboxRow,
} from '@/components/sections/shared/SettingsSection';

const formatTime = (timestamp: number | null, timeFormatPreference: TimeFormatPreference) => {
  if (!timestamp) return '-';
  try {
    return formatTimeForPreference(timestamp, timeFormatPreference, { fallback: '-' });
  } catch {
    return '-';
  }
};

interface ModelInfo {
  name: string;
  windows: UsageWindows;
}

export const UsagePage: React.FC = () => {
  const { t } = useI18n();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const { machine, online, name: machineName, reach } = useUsageMachine();
  const results = useQuotaScope(machine, (scope) => scope.results);
  const selectedProviderId = useQuotaStore((state) => state.selectedProviderId);
  const setSelectedProvider = useQuotaStore((state) => state.setSelectedProvider);
  const fetchProviderQuota = useQuotaStore((state) => state.fetchProviderQuota);
  const ensureLoadedForRuntime = useQuotaStore((state) => state.ensureLoadedForRuntime);
  const isLoading = useQuotaScope(machine, (scope) => scope.isLoading);
  const blink = useWaitingBlink(isLoading);
  const lastUpdated = useQuotaScope(machine, (scope) => scope.lastUpdated);
  const refreshErrors = useQuotaScope(machine, (scope) => scope.refreshErrors);
  const unavailable = useQuotaScope(machine, (scope) => scope.unavailable);
  const scopeLoaded = useQuotaScope(machine, (scope) => scope.loadedRuntimeKey !== null);
  const dropdownProviderIds = useQuotaDropdownProviderIds(machine);
  const setProviderInDropdown = useQuotaStore((state) => state.setProviderInDropdown);
  const selectedModels = useQuotaStore((state) => state.selectedModels);
  const setSelectedModels = useQuotaStore((state) => state.setSelectedModels);
  const applyDefaultSelections = useQuotaStore((state) => state.applyDefaultSelections);
  const providers = useQuotaProviders(machine);

  useQuotaAutoRefresh(online, true, machine);

  React.useEffect(() => {
    if (selectedProviderId && (!scopeLoaded || providers.some((provider) => provider.id === selectedProviderId))) {
      return;
    }
    if (results.length === 0) {
      return;
    }
    const firstConfigured = results.find((entry) => entry.configured)?.providerId;
    setSelectedProvider(firstConfigured ?? providers[0]?.id ?? null);
  }, [providers, results, scopeLoaded, selectedProviderId, setSelectedProvider]);

  const selectedResult = results.find((entry) => entry.providerId === selectedProviderId) ?? null;

  const providerMeta = providers.find((provider) => provider.id === selectedProviderId);
  const providerName = providerMeta?.name ?? selectedProviderId ?? t('settings.usage.sidebar.title');
  const usage = selectedResult?.usage;
  const accountLabel = selectedResult?.accountLabel;
  const isOpenCodeGo = selectedProviderId === 'opencode-go';
  const refreshError = selectedProviderId ? refreshErrors[selectedProviderId] : undefined;
  const selectedProviderError = refreshError
    ? usage
      ? t('header.services.usageRefreshFailedStale', { error: refreshError })
      : refreshError
    : selectedResult?.configured && selectedResult.error
      ? selectedResult.error
      : null;
  const showInDropdown = selectedProviderId ? dropdownProviderIds.includes(selectedProviderId) : false;
  const credentialProviderId = selectedProviderId === 'exe-dev'
    || selectedProviderId === 'cursor'
    || selectedProviderId === 'zenmux'
    ? selectedProviderId
    : null;
  const hasCredentialsForm = credentialProviderId !== null;
  const handleDropdownToggle = React.useCallback((enabled: boolean) => {
    if (!selectedProviderId) {
      return;
    }
    void updateDesktopSettings({ usageDropdownProviders: setProviderInDropdown(selectedProviderId, enabled) });
  }, [selectedProviderId, setProviderInDropdown]);

  const providerModels = React.useMemo((): ModelInfo[] => {
    if (!usage?.models) return [];
    return Object.entries(usage.models)
      .map(([name, modelUsage]) => ({ name, windows: modelUsage }))
      .filter((model) => Object.keys(model.windows.windows).length > 0);
  }, [usage?.models]);

  React.useEffect(() => {
    if (selectedProviderId && providerModels.length > 0) {
      applyDefaultSelections(selectedProviderId, providerModels.map((m) => m.name));
    }
  }, [selectedProviderId, providerModels, applyDefaultSelections]);

  const modelsByFamily = React.useMemo(() => {
    if (!selectedProviderId || providerModels.length === 0) {
      return new Map<string | null, ModelInfo[]>();
    }
    return groupModelsByFamilyWithGetter(
      providerModels,
      (model) => model.name,
      selectedProviderId as QuotaProviderId
    );
  }, [providerModels, selectedProviderId]);

  const sortedFamilies = React.useMemo(() => {
    if (!selectedProviderId) return [];
    const families = getAllModelFamilies(selectedProviderId as QuotaProviderId);
    return sortModelFamilies(families);
  }, [selectedProviderId]);

  const [collapsedFamilies, setCollapsedFamilies] = React.useState<Record<string, boolean>>(() => {
    return {};
  });

  const toggleFamilyCollapsed = React.useCallback((familyId: string) => {
    setCollapsedFamilies((prev) => ({
      ...prev,
      [familyId]: !prev[familyId],
    }));
  }, []);

  const providerSelectedModels = React.useMemo(
    () => (selectedProviderId ? (selectedModels[selectedProviderId] ?? []) : []),
    [selectedModels, selectedProviderId],
  );
  const providerModelNames = React.useMemo(() => providerModels.map((model) => model.name), [providerModels]);
  const visibleModelNames = React.useMemo(
    () => new Set(selectedProviderId
      ? selectVisibleModelNames(selectedProviderId, providerModelNames, providerSelectedModels)
      : []),
    [providerModelNames, providerSelectedModels, selectedProviderId],
  );

  const handleModelToggle = React.useCallback((modelName: string) => {
    if (!selectedProviderId) return;
    const nextSelected = toggleVisibleModel(selectedProviderId, providerModelNames, providerSelectedModels, modelName);
    setSelectedModels(selectedProviderId, nextSelected);
    void updateDesktopSettings({ usageSelectedModels: { ...selectedModels, [selectedProviderId]: nextSelected } });
  }, [providerModelNames, providerSelectedModels, selectedModels, selectedProviderId, setSelectedModels]);

  const machineUnavailable: MachineUnavailableReason | null = machine === null
    ? null
    : !online
      ? (reach === 'checking' ? null : reach === 'needs_update' ? 'outdated' : reach === 'refused' ? 'forbidden' : 'offline')
      : unavailable;
  if (machine && machineUnavailable) {
    return (
      <SettingsMachineUnavailable area="usage" machine={machine} name={machineName ?? machine} reason={machineUnavailable} onRetry={() => {
        void retryMachine(machine).catch(() => undefined).then(() => ensureLoadedForRuntime({ refresh: true, allProviders: true, machine }));
      }} />
    );
  }
  if (machine && !online) return null;

  if (!selectedProviderId) {
    return (
        <div className="flex h-full items-center justify-center text-muted-foreground">
        <p className="typography-ui-label">{t('settings.usage.page.empty.selectProvider')}</p>
      </div>
    );
  }

  return (
    <SettingsPageLayout
      title={t('settings.usage.page.header.providerUsage', { provider: providerName })}
      titleLeading={<QuotaProviderLogo providerId={selectedProviderId} className="h-5 w-5 shrink-0" />}
      description={
        isLoading ? (
          <span className={cn('typography-settings-description text-muted-foreground', blink)}>{t('settings.usage.page.header.refreshing')}</span>
        ) : selectedResult?.planLabel ? (
          t('settings.usage.page.header.lastUpdatedWithPlan', {
            plan: selectedResult.planLabel,
            time: formatTime(lastUpdated, timeFormatPreference),
          })
        ) : accountLabel && !isOpenCodeGo ? (
          t('settings.usage.page.header.lastUpdatedWithAccount', {
            account: accountLabel,
            time: formatTime(lastUpdated, timeFormatPreference),
          })
        ) : (
          t('settings.usage.page.header.lastUpdated', { time: formatTime(lastUpdated, timeFormatPreference) })
        )
      }
      showSaveStatus
    >
      <SettingsSection settingsItem="usage.work-status-panel">
        <SettingsCheckboxRow
          checked={showInDropdown}
          onChange={handleDropdownToggle}
          label={t('settings.usage.page.options.showInWorkStatus')}
          ariaLabel={t('settings.usage.page.options.showInWorkStatusAria')}
          info={t('settings.usage.page.options.showInWorkStatusTooltip')}
        />
      </SettingsSection>

      {!selectedResult && (
        <p className="typography-ui-label text-foreground pb-8">{t('settings.usage.page.state.noData')}</p>
      )}

      {selectedProviderError && (
        <div className="mb-8 rounded-lg bg-[var(--status-error-background)] px-4 py-3">
          <p className="typography-ui-label font-medium text-[var(--status-error)]">{t('settings.usage.page.state.refreshFailedTitle')}</p>
          <p dir="auto" className="typography-meta text-[var(--status-error)]/80 mt-1">{selectedProviderError}</p>
        </div>
      )}

      {selectedResult && !selectedResult.configured && !hasCredentialsForm && (
        <div className="mb-8 rounded-lg bg-[var(--status-warning-background)] px-4 py-3">
          {machine ? (
            <>
              <p className="typography-ui-label font-medium text-[var(--status-warning)]">
                {selectedProviderId === 'claude' ? t('settings.usage.page.state.claudeSignedOutTitle') : t('settings.usage.page.state.providerNotConfiguredTitle')}
              </p>
              <p dir="auto" className="typography-meta text-[var(--status-warning)] mt-1">{t('settings.usage.page.state.setUpOnMachine', { machine: machineName ?? machine })}</p>
            </>
          ) : selectedProviderId === 'claude' ? (
            <>
              <p className="typography-ui-label font-medium text-[var(--status-warning)]">{t('settings.usage.page.state.claudeSignedOutTitle')}</p>
              <ClaudeCodeSignIn onSignedIn={() => void fetchProviderQuota('claude')} />
            </>
          ) : (
            <>
              <p className="typography-ui-label font-medium text-[var(--status-warning)]">{t('settings.usage.page.state.providerNotConfiguredTitle')}</p>
              <p className="typography-meta text-[var(--status-warning)]/80 mt-1">
                {t('settings.usage.page.state.providerNotConfiguredDescription')}
              </p>
            </>
          )}
        </div>
      )}

      {credentialProviderId && !machine && (
        <QuotaCredentials providerId={credentialProviderId} providerName={providerName} />
      )}
      {credentialProviderId && machine && selectedResult && !selectedResult.configured && (
        <div className="mb-8 rounded-lg bg-[var(--status-warning-background)] px-4 py-3">
          <p className="typography-ui-label font-medium text-[var(--status-warning)]">{t('settings.usage.page.state.providerNotConfiguredTitle')}</p>
          <p dir="auto" className="typography-meta text-[var(--status-warning)] mt-1">{t('settings.usage.page.state.setUpOnMachine', { machine: machineName ?? machine })}</p>
        </div>
      )}

      {usage?.windows && Object.keys(usage.windows).length > 0 && (
        <SettingsSection
          settingsItem="usage.model-quotas"
          description={isOpenCodeGo && accountLabel ? <bdi className="wrap-anywhere">{accountLabel}</bdi> : undefined}
        >
          <div className="divide-y divide-[var(--surface-subtle)]">
            {Object.entries(usage.windows).map(([label, window]) => (
              <UsageCard key={label} title={label} window={window} providerId={selectedProviderId} showGiftReset machine={machine} />
            ))}
          </div>
        </SettingsSection>
      )}

      {usage?.consoleBudgets && <ConsoleBudgetsSection consoleBudgets={usage.consoleBudgets} />}

      {providerModels.length > 0 && (
        <SettingsSection
          title={t('settings.usage.page.section.modelQuotas')}
          contentClassName="space-y-3"
        >
          {sortedFamilies.map((family) => {
            const familyModels = modelsByFamily.get(family.id) ?? [];
            if (familyModels.length === 0) return null;

            const isCollapsed = collapsedFamilies[family.id] ?? false;

            return (
              <section key={family.id} className="p-2">
                <Collapsible
                  open={!isCollapsed}
                  onOpenChange={() => toggleFamilyCollapsed(family.id)}
                >
                  <CollapsibleTrigger className="flex w-full items-center justify-between py-0.5 group">
                    <div className="flex items-center gap-1.5 text-start">
                      <span className="typography-ui-label font-normal text-foreground">{family.labelKey ? t(family.labelKey) : family.label}</span>
                      <span className="typography-micro text-muted-foreground">
                        ({familyModels.length})
                      </span>
                    </div>
                    {isCollapsed ? (
                      <Icon name="arrow-right-s" className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                    ) : (
                      <Icon name="arrow-down-s" className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                    )}
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="divide-y divide-[var(--surface-subtle)] mt-1">
                      {familyModels.map((model) => {
                        const entries = Object.entries(model.windows.windows);
                        if (entries.length === 0) return null;
                        const [label, window] = entries[0];
                        const isShown = visibleModelNames.has(model.name);

                        return (
                          <UsageCard
                            key={model.name}
                            title={label}
                            subtitle={model.name}
                            window={window}
                            providerId={selectedProviderId}
                            showToggle
                            toggleEnabled={isShown}
                            toggleDisabled={isShown && visibleModelNames.size === 1}
                            onToggle={() => handleModelToggle(model.name)}
                          />
                        );
                      })}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </section>
            );
          })}

          {(() => {
            const otherModels = modelsByFamily.get(null) ?? [];
            if (otherModels.length === 0) return null;

            const isCollapsed = collapsedFamilies['other'] ?? false;

            return (
              <section className="p-2">
                <Collapsible
                  open={!isCollapsed}
                  onOpenChange={() => toggleFamilyCollapsed('other')}
                >
                  <CollapsibleTrigger className="flex w-full items-center justify-between py-0.5 group">
                    <div className="flex items-center gap-1.5 text-start">
                      <span className="typography-ui-label font-normal text-foreground">{t('settings.usage.page.section.otherModels')}</span>
                      <span className="typography-micro text-muted-foreground">
                        ({otherModels.length})
                      </span>
                    </div>
                    {isCollapsed ? (
                      <Icon name="arrow-right-s" className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                    ) : (
                      <Icon name="arrow-down-s" className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                    )}
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="divide-y divide-[var(--surface-subtle)] mt-1">
                      {otherModels.map((model) => {
                        const entries = Object.entries(model.windows.windows);
                        if (entries.length === 0) return null;
                        const [label, window] = entries[0];
                        const isShown = visibleModelNames.has(model.name);

                        return (
                          <UsageCard
                            key={model.name}
                            title={label}
                            subtitle={model.name}
                            window={window}
                            providerId={selectedProviderId}
                            showToggle
                            toggleEnabled={isShown}
                            toggleDisabled={isShown && visibleModelNames.size === 1}
                            onToggle={() => handleModelToggle(model.name)}
                          />
                        );
                      })}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </section>
            );
          })()}
        </SettingsSection>
      )}

      {selectedResult?.configured && usage && Object.keys(usage.windows ?? {}).length === 0 &&
        providerModels.length === 0 && !usage.consoleBudgets && (
        <div className="pb-8">
          <p className="typography-ui-label text-foreground">{t('settings.usage.page.state.noQuotaWindowsTitle')}</p>
          <p className="typography-meta text-muted-foreground mt-1">{t('settings.usage.page.state.noQuotaWindowsDescription')}</p>
        </div>
      )}
    </SettingsPageLayout>
  );
};

import React from 'react';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { QuotaProviderLogo } from '@/components/usage/QuotaProviderLogo';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Icon } from "@/components/icon/Icon";
import { cn } from '@/lib/utils';
import { resolveUsageTone } from '@/lib/quota';
import { useQuotaAutoRefresh, useQuotaProviders, useQuotaScope, useQuotaStore } from '@/stores/useQuotaStore';
import { isVSCodeRuntime } from '@/lib/desktop';
import { SettingsMachinePicker } from '@/components/sections/shared/SettingsTargetPicker';
import { useUsageMachine } from './useUsageMachine';
import { updateDesktopSettings } from '@/lib/persistence';
import { useI18n } from '@/lib/i18n';
import { SETTINGS_SECTION_TITLE_CLASS } from '@/components/sections/shared/SettingsSection';

interface UsageSidebarProps {
  onItemSelect?: () => void;
}

const getUsagePercent = (usage: { windows?: Record<string, { usedPercent: number | null }> } | null | undefined) => {
  const windows = usage?.windows ?? {};
  const values = Object.values(windows)
    .map((window) => window.usedPercent)
    .filter((value): value is number => typeof value === 'number');
  if (values.length === 0) {
    return null;
  }
  return Math.max(...values);
};

export const UsageSidebar: React.FC<UsageSidebarProps> = ({ onItemSelect }) => {
  const { t } = useI18n();
  const { machine, online } = useUsageMachine();
  const results = useQuotaScope(machine, (scope) => scope.results);
  const selectedProviderId = useQuotaStore((state) => state.selectedProviderId);
  const setSelectedProvider = useQuotaStore((state) => state.setSelectedProvider);
  const fetchAllQuotas = useQuotaStore((state) => state.fetchAllQuotas);
  const isLoading = useQuotaScope(machine, (scope) => scope.isLoading);
  const usageDisplayMode = useQuotaStore((state) => state.displayMode);
  const setUsageDisplayMode = useQuotaStore((state) => state.setDisplayMode);
  const usageResetDisplay = useQuotaStore((state) => state.resetDisplay);
  const setUsageResetDisplay = useQuotaStore((state) => state.setResetDisplay);
  const providers = useQuotaProviders(machine);
  useQuotaAutoRefresh(online, true, machine);

  const persistUsageSettings = React.useCallback(async (changes: { usageDisplayMode?: 'usage' | 'remaining'; usageResetDisplay?: 'absolute' | 'relative'; usageDropdownProviders?: string[] }) => {
    try {
      await updateDesktopSettings(changes);
    } catch (error) {
      console.warn('Failed to save usage settings:', error);
    }
  }, []);

  const handleUsageDisplayModeChange = React.useCallback((value: string) => {
    if (value !== 'usage' && value !== 'remaining') {
      return;
    }
    setUsageDisplayMode(value);
    void persistUsageSettings({ usageDisplayMode: value });
  }, [persistUsageSettings, setUsageDisplayMode]);

  const handleUsageResetDisplayChange = React.useCallback((value: string) => {
    if (value !== 'absolute' && value !== 'relative') {
      return;
    }
    setUsageResetDisplay(value);
    void persistUsageSettings({ usageResetDisplay: value });
  }, [persistUsageSettings, setUsageResetDisplay]);

  const bgClass = 'bg-background';

  return (
    <div className={cn('flex h-full flex-col', bgClass)}>
      <div className="border-b px-3 pt-4 pb-3">
        <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
          <h2 className={cn(SETTINGS_SECTION_TITLE_CLASS, 'shrink-0')}>{t('settings.usage.sidebar.title')}</h2>
          {!isVSCodeRuntime() && <span className="flex min-w-0 typography-ui-label text-muted-foreground empty:hidden"><SettingsMachinePicker area="usage" /></span>}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="typography-meta text-muted-foreground">{t('settings.usage.sidebar.total', { count: providers.length })}</span>
          <div className="flex items-center gap-2">
            <Button size="sm"
              variant="ghost"
              className="h-7 w-7 px-0 text-muted-foreground"
              onClick={() => fetchAllQuotas(machine)}
              aria-label={t('settings.usage.sidebar.actions.refreshAria')}
              title={t('settings.usage.sidebar.actions.refreshTitle')}
              disabled={isLoading || !online}
            >
              <Icon name="refresh" className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
            </Button>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="typography-micro text-muted-foreground">{t('settings.usage.sidebar.field.display')}</span>
          <Select value={usageDisplayMode} onValueChange={handleUsageDisplayModeChange}>
            <SelectTrigger className="w-fit">
              <SelectValue>
                {usageDisplayMode === 'remaining'
                  ? t('settings.usage.sidebar.field.displayModeRemaining')
                  : t('settings.usage.sidebar.field.displayModeUsage')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="usage">{t('settings.usage.sidebar.field.displayModeUsage')}</SelectItem>
              <SelectItem value="remaining">{t('settings.usage.sidebar.field.displayModeRemaining')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="typography-micro text-muted-foreground">{t('settings.usage.sidebar.field.resetTime')}</span>
          <Select value={usageResetDisplay} onValueChange={handleUsageResetDisplayChange}>
            <SelectTrigger className="w-fit" aria-label={t('settings.usage.sidebar.field.resetTime')}>
              <SelectValue>
                {usageResetDisplay === 'relative'
                  ? t('settings.usage.sidebar.field.resetTimeRelative')
                  : t('settings.usage.sidebar.field.resetTimeAbsolute')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="absolute">{t('settings.usage.sidebar.field.resetTimeAbsolute')}</SelectItem>
              <SelectItem value="relative">{t('settings.usage.sidebar.field.resetTimeRelative')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <ScrollableOverlay outerClassName="flex-1 min-h-0" className="space-y-1 px-3 py-2 overflow-x-hidden">
        {providers.map((provider) => {
          const result = results.find((entry) => entry.providerId === provider.id);
          const percent = getUsagePercent(result?.usage);
          const tone = resolveUsageTone(percent);
          const isSelected = provider.id === selectedProviderId;
          const configured = result?.configured;

          const statusStyle = !configured
            ? { backgroundColor: 'var(--surface-muted-foreground)', opacity: 0.4 }
            : tone === 'critical'
              ? { backgroundColor: 'var(--status-error)' }
              : tone === 'warn'
                ? { backgroundColor: 'var(--status-warning)' }
                : { backgroundColor: 'var(--status-success)' };

          return (
            <div
              key={provider.id}
              className={cn(
                'group relative flex items-center rounded-md px-1.5 py-1 transition-all duration-200',
                isSelected ? 'bg-interactive-selection' : 'hover:bg-interactive-hover'
              )}
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedProvider(provider.id);
                  onItemSelect?.();
                }}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="h-2.5 w-2.5 rounded-full flex-shrink-0" style={statusStyle} />
                <QuotaProviderLogo providerId={provider.id} className="h-4 w-4 flex-shrink-0" />
                <span className="typography-ui-label font-normal truncate flex-1 min-w-0 text-foreground">
                  {provider.name}
                </span>
              {configured === false && (
                <span className="typography-micro text-muted-foreground flex-shrink-0">{t('settings.usage.sidebar.status.notSet')}</span>
              )}
            </button>
          </div>
          );
        })}
      </ScrollableOverlay>
    </div>
  );
};

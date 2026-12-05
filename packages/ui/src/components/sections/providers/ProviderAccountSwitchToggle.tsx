import React from 'react';
import { SettingsCheckboxRow } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';

interface ProviderAccountSwitchToggleProps {
  providerId: string;
  accountCount: number;
  borrows: boolean;
}

export const ProviderAccountSwitchToggle: React.FC<ProviderAccountSwitchToggleProps> = ({ providerId, accountCount, borrows }) => {
  const { t } = useI18n();
  const [providers, setProviders] = React.useState<string[] | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void loadDesktopSettings()
      .then((settings) => {
        if (!cancelled) setProviders(settings?.accountSwitchProviders ?? []);
      })
      .catch(() => {
        if (!cancelled) setProviders([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (providers === null) return null;

  const canSwitch = accountCount > 1;
  const withChoice = (list: string[], checked: boolean) => (checked
    ? Array.from(new Set([...list, providerId]))
    : list.filter((id) => id !== providerId));
  const handleChange = async (checked: boolean) => {
    setProviders(withChoice(providers, checked));
    const stored = await loadDesktopSettings()
      .then((settings) => settings?.accountSwitchProviders ?? [])
      .catch(() => providers);
    const next = withChoice(stored, checked);
    setProviders(next);
    const result = await updateDesktopSettings({ accountSwitchProviders: next });
    if (!result.ok) setProviders(stored);
  };

  return (
    <SettingsCheckboxRow
      checked={canSwitch && providers.includes(providerId)}
      onChange={(checked) => void handleChange(checked)}
      disabled={!canSwitch}
      label={borrows ? t('settings.providers.accounts.borrowOnLimit') : t('settings.providers.accounts.switchOnLimit')}
      ariaLabel={borrows ? t('settings.providers.accounts.borrowOnLimit') : t('settings.providers.accounts.switchOnLimit')}
      info={borrows ? t('settings.providers.accounts.borrowOnLimitInfo') : t('settings.providers.accounts.switchOnLimitInfo')}
      description={canSwitch ? undefined : t('settings.providers.accounts.switchOnLimitNeedsAccounts')}
    />
  );
};

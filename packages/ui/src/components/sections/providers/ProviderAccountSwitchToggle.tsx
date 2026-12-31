import React from 'react';
import { SettingsCheckboxRow } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { z } from 'zod';

const response = z.object({ enabled: z.boolean() });

interface ProviderAccountSwitchToggleProps {
  providerId: string;
  directory: string | null;
  accountCount: number;
  borrows: boolean;
}

export const ProviderAccountSwitchToggle: React.FC<ProviderAccountSwitchToggleProps> = ({ providerId, directory, accountCount, borrows }) => {
  const { t } = useI18n();
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState(false);
  const route = `/api/config/provider-account-switch/${encodeURIComponent(providerId)}`;
  const [legacy, setLegacy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    void runtimeFetch(route, { directory }).then(async (res) => {
        const routeMissing = res.status === 404 || res.status === 405
          || (res.ok && res.headers.get('content-type')?.startsWith('text/html'));
        if (routeMissing && !nodeIdOfLocation(directory) && !cancelled) {
          const settings = await loadDesktopSettings();
          if (!settings) throw new Error('Settings unavailable');
          if (!cancelled) {
            setLegacy(true);
            setEnabled(settings.accountSwitchProviders?.includes(providerId) ?? false);
          }
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const value = response.parse(await res.json());
        if (!cancelled) setEnabled(value.enabled);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [directory, providerId, route]);

  const canSwitch = accountCount > 1;
  const handleChange = async (checked: boolean) => {
    setPending(true);
    setError(false);
    try {
      if (legacy && !nodeIdOfLocation(directory)) {
        const current = captureRuntimeInstance();
        const settings = await loadDesktopSettings();
        if (!current() || !settings) throw new Error('Settings unavailable');
        const providers = new Set(settings.accountSwitchProviders ?? []);
        if (checked) providers.add(providerId);
        else providers.delete(providerId);
        const saved = await updateDesktopSettings({ accountSwitchProviders: [...providers] });
        if (!saved.ok) throw new Error('Settings update failed');
        setEnabled(checked);
        return;
      }
      const res = await runtimeFetch(route, { directory, method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: checked }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setEnabled(response.parse(await res.json()).enabled);
    } catch { setError(true); }
    finally { setPending(false); }
  };

  return (
    <SettingsCheckboxRow
      checked={canSwitch && enabled === true}
      onChange={(checked) => void handleChange(checked)}
      disabled={!canSwitch || pending || enabled === null}
      loading={pending}
      label={borrows ? t('settings.providers.accounts.borrowOnLimit') : t('settings.providers.accounts.switchOnLimit')}
      ariaLabel={borrows ? t('settings.providers.accounts.borrowOnLimit') : t('settings.providers.accounts.switchOnLimit')}
      info={borrows ? t('settings.providers.accounts.borrowOnLimitInfo') : t('settings.providers.accounts.switchOnLimitInfo')}
      description={error ? t(enabled === null ? 'common.unavailable' : 'settings.common.status.saveFailed') : canSwitch ? undefined : t('settings.providers.accounts.switchOnLimitNeedsAccounts')}
    />
  );
};

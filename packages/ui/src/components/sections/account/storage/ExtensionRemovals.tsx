import React from 'react';

import { SettingsGroupTitle, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { BusyButton } from '@/components/sections/BusyButton';
import { toast } from '@/components/ui';
import { keepSyncedExtension, useSyncRemovals } from '@/hooks/useSyncRemovals';
import { uninstallGuest } from '@/lib/guests/install';
import { useI18n } from '@/lib/i18n';

export const ExtensionRemovals: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const { t } = useI18n();
  const { removals, reload } = useSyncRemovals(enabled);
  const [busy, setBusy] = React.useState<string | null>(null);
  if (!enabled || removals.length === 0) return null;

  const act = async (id: string, task: () => Promise<boolean>) => {
    setBusy(id);
    try {
      if (!await task()) toast.error(t('settings.account.storage.removals.failed'));
    } finally {
      setBusy(null);
      reload();
    }
  };

  return (
    <div className="space-y-1.5">
      <SettingsGroupTitle>{t('settings.account.storage.removals.title')}</SettingsGroupTitle>
      <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.removals.description')}</p>
      <ul className="space-y-1">
        {removals.map((removal) => (
          <li key={removal.id} className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 truncate typography-ui-label text-foreground">{removal.name}</span>
            <BusyButton size="sm" variant="outline" busy={busy !== null} onClick={() => void act(removal.id, () => keepSyncedExtension(removal.id))}>
              {t('settings.account.storage.removals.keep')}
            </BusyButton>
            <BusyButton size="sm" variant="destructive" busy={busy !== null} onClick={() => void act(removal.id, async () => (await uninstallGuest(removal.id)).ok)}>
              {t('settings.account.storage.removals.remove')}
            </BusyButton>
          </li>
        ))}
      </ul>
    </div>
  );
};

import React from 'react';

import { SettingsCheckboxRow, SettingsSection, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { StorageRequestError, type AccountStorageBackend } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

/** One archive of everything the account holds, read and decrypted by this machine. */
export const AccountExportSection: React.FC<{ backend: AccountStorageBackend; secretsAllowed: boolean }> = ({ backend, secretsAllowed }) => {
  const { t } = useI18n();
  const [includeSecrets, setIncludeSecrets] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const runExport = async () => {
    setBusy(true);
    try {
      const { blob, filename } = await backend.exportArchive(includeSecrets && secretsAllowed);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      queueMicrotask(() => URL.revokeObjectURL(url));
      toast.success(t('settings.account.export.done'));
    } catch (error) {
      const code = error instanceof StorageRequestError ? error.code : 'failed';
      toast.error(code === 'sync_off' ? t('settings.account.export.syncOff') : t('settings.account.export.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSection title={t('settings.account.export.title')} settingsItem="account.export">
      <div className="space-y-3">
        <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.export.description')}</p>
        {secretsAllowed ? (
          <SettingsCheckboxRow
            checked={includeSecrets}
            onChange={setIncludeSecrets}
            label={t('settings.account.export.includeSecrets')}
            description={t('settings.account.export.includeSecretsHint')}
          />
        ) : null}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void runExport()}>{t('settings.account.export.action')}</Button>
      </div>
    </SettingsSection>
  );
};
